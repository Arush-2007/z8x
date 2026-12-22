import type { JsonObject } from "@z8x/core/contracts";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { engineTest, numbers } from "./setup";

const t = engineTest();

// Every query of this program goes through here, whoever sends it.
let texts: string[] = [];
const { query } = pg.Client.prototype;
beforeAll(async () => {
  await t.findUrl();
  pg.Client.prototype.query = function (this: pg.Client, ...args: never[]) {
    const [first] = args as unknown as [string | { text: string }];
    texts.push(typeof first === "string" ? first : first.text);
    return Reflect.apply(query, this, args);
  } as typeof query;
});
afterAll(() => {
  pg.Client.prototype.query = query;
});

/** A chain of steps, with reads and writes spread evenly among cheap ones. */
function chain(length: number, reads: number, writes: number) {
  const kinds = Array.from({ length }, () => "pass");
  const special = [
    ...Array.from({ length: reads }, () => "rows"),
    ...Array.from({ length: writes }, () => "ask"),
  ];
  special.forEach((kind, at) => {
    kinds[Math.floor(((at + 0.5) * length) / special.length)] = kind;
  });
  const steps = kinds.map((kind, at): [string, string, JsonObject] => {
    const before = at === 0 ? "begin" : `s${at - 1}`;
    return [
      `s${at}`,
      kind,
      kind === "rows" ? { count: "1", size: "1" } : { n: `@<${before}.n>@` },
    ];
  });
  const lines = steps.map(([id], at) =>
    at === 0 ? `begin > ${id}` : `s${at - 1} > ${id}`,
  );
  return { steps, lines };
}

/** Runs it several times, one after another, and measures the median run. */
async function measure(
  { steps, lines }: ReturnType<typeof chain>,
  items = [{ n: 1 }],
) {
  const w = await t.workflow(await t.workspace(), steps, lines);
  const measured: { trips: number; ms: number }[] = [];
  for (let round = 0; round < 7; round += 1) {
    const [id = ""] = await t.start(w, items);
    let finish = () => {};
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const adapters = t.adapters();
    const { finishRun } = adapters.runs;
    adapters.runs.finishRun = async (...args) => {
      const answer = await finishRun(...args);
      finish();
      return answer;
    };
    texts = [];
    const startedAt = performance.now();
    // The looks and saves that come with the clock, one of each a second, would
    // make the number depend on how fast this machine is.
    const settings = { lookEveryMs: 60_000, saveEveryMs: 60_000 };
    const worker = t.worker({ adapters, settings });
    await finished;
    const ms = performance.now() - startedAt;
    const trips = texts.filter((text) => !text.startsWith("LISTEN")).length;
    worker.stop();
    await worker.finished;
    expect((await t.run(id)).status).toBe("succeeded");
    measured.push({ trips, ms });
  }
  const middle = (values: number[]) =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
  return {
    trips: Math.max(...measured.map(({ trips }) => trips)),
    ms: Math.round(middle(measured.map(({ ms }) => ms))),
  };
}

test("trips to the database depend on what is sent, not on the steps", async () => {
  const short = await measure(chain(60, 5, 5));
  const long = await measure(chain(600, 5, 5));
  const many = await measure(chain(1, 0, 1), numbers(1_000));
  console.log({
    "60 steps": short,
    "600 steps": long,
    "1,000 items sent": many,
  });
  expect(short.trips).toBeLessThan(20);
  expect(long.trips).toBe(short.trips);
  expect(many.trips).toBeLessThan(120);
}, 60_000);
