import type { RunPlace } from "@z8x/adapters/postgres";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type LiveRun, LiveRuns } from "./live-runs";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Runs in memory. A change has to be told, or be seen by a glance. */
function setUp() {
  const texts = new Map<string, string>();
  const reads: string[] = [];
  let tell: (runId: string | null) => void = () => {};
  let listeners = 0;
  let glances = 0;
  let failing = false;
  const keyOf = ({ workspaceId, runId, workflowId }: RunPlace) =>
    `${workspaceId}/${runId ?? workflowId}`;
  const live = new LiveRuns({
    listen(callback) {
      listeners += 1;
      tell = callback;
    },
    async read(place) {
      const key = keyOf(place);
      reads.push(key);
      if (failing) throw new Error("The database is away");
      const json = texts.get(key);
      if (json === undefined) return null;
      const runId = place.runId ?? "latest";
      return { runId, versionId: "", isOver: false, glance: "", json };
    },
    async glance(places) {
      glances += 1;
      if (failing) throw new Error("The database is away");
      return places.map((place) => texts.get(`glance ${keyOf(place)}`) ?? "");
    },
  });
  const watch = (place: RunPlace) => {
    const seen: (string | null)[] = [];
    const stop = live.watch(place, (run: LiveRun | null) =>
      seen.push(run?.json ?? null),
    );
    return { seen, stop };
  };
  return {
    texts,
    reads,
    watch,
    tell: (runId: string | null) => tell(runId),
    counts: () => ({ listeners, glances }),
    fail: (isFailing: boolean) => {
      failing = isFailing;
    },
  };
}

const run = { workspaceId: "a", runId: "1" };

test("many people who watch many saves cost one read a second", async () => {
  const t = setUp();
  t.texts.set("a/1", "0");
  const people = Array.from({ length: 30 }, () => t.watch(run));
  await vi.advanceTimersByTimeAsync(0);
  expect(t.reads).toHaveLength(1);

  for (let at = 1; at <= 100; at += 1) {
    t.texts.set("a/1", String(at));
    t.tell("1");
    await vi.advanceTimersByTimeAsync(100);
  }
  await vi.advanceTimersByTimeAsync(1_000);
  expect(t.reads.length).toBeGreaterThanOrEqual(10);
  expect(t.reads.length).toBeLessThanOrEqual(12);
  for (const { seen } of people) {
    expect(seen).toEqual(people[0]?.seen);
    expect(seen.at(-1)).toBe("100");
  }
  expect(t.counts().listeners).toBe(1);
  expect(t.counts().glances).toBeLessThanOrEqual(11);
});

test("somebody who comes later sees the run at once, and nothing twice", async () => {
  const t = setUp();
  t.texts.set("a/1", "same");
  const first = t.watch(run);
  await vi.advanceTimersByTimeAsync(0);
  expect(t.watch(run).seen).toEqual(["same"]);
  t.tell("1");
  t.tell("another run");
  await vi.advanceTimersByTimeAsync(5_000);
  expect(t.reads).toHaveLength(2);
  expect(first.seen).toEqual(["same"]);
});

test("two workspaces never share what they watch", async () => {
  const t = setUp();
  t.texts.set("a/1", "secret");
  const own = t.watch(run);
  await vi.advanceTimersByTimeAsync(0);
  const other = t.watch({ ...run, workspaceId: "b" });
  await vi.advanceTimersByTimeAsync(0);
  expect(own.seen).toEqual(["secret"]);
  expect(other.seen).toEqual([null]);
});

test("a glance finds a change that nobody was told about", async () => {
  const t = setUp();
  const { seen } = t.watch({ workspaceId: "a", workflowId: "w" });
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toEqual([null]);
  t.texts.set("a/w", "taken by a worker");
  t.texts.set("glance a/w", "running");
  await vi.advanceTimersByTimeAsync(1_500);
  expect(seen).toEqual([null, "taken by a worker"]);
});

test("everything is read again after the listener was away", async () => {
  const t = setUp();
  t.texts.set("a/1", "before");
  const { seen } = t.watch(run);
  await vi.advanceTimersByTimeAsync(5_000);
  t.texts.set("a/1", "after");
  t.tell(null);
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toEqual(["before", "after"]);
});

test("a database that is away is tried again, and reported once", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const t = setUp();
  t.texts.set("a/1", "here");
  t.fail(true);
  const { seen } = t.watch(run);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(seen).toEqual([]);
  expect(errors).toHaveBeenCalledTimes(1);
  t.fail(false);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(seen).toEqual(["here"]);
  errors.mockRestore();
});

test("nothing is asked any more once the last person has left", async () => {
  const t = setUp();
  t.texts.set("a/1", "here");
  const [first, second] = [t.watch(run), t.watch(run)];
  await vi.advanceTimersByTimeAsync(0);
  first.stop();
  t.tell("1");
  second.stop();
  await vi.advanceTimersByTimeAsync(1_000);
  const { glances } = t.counts();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(t.reads).toHaveLength(1);
  expect(t.counts()).toEqual({ listeners: 1, glances });

  // The next one starts it again, without a second listener.
  const { seen } = t.watch(run);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(seen).toEqual(["here"]);
  expect(t.counts().listeners).toBe(1);
  expect(t.counts().glances).toBeGreaterThan(glances);
});
