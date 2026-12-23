import { inputItems } from "@z8x/core/node-format";
import { expect, test } from "vitest";
import wait from ".";

const run = (settings: object[], resumed: { after: "wait" } | null = null) =>
  wait.run?.({
    items: inputItems(
      settings.map((one, index) => ({
        input: wait.input.parse(one),
        key: `key-${index}`,
      })),
    ),
    connection: null,
    tools: { timeZone: "Asia/Kolkata" } as never,
    resumed,
  });
const until = (date: string) => ({ mode: "until", date });
const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();

test("several items wait until the latest time, and a bad date fails alone", async () => {
  const latest = inDays(3);
  const settings = [until(inDays(1)), until(latest), until("soon")];
  const asleep = await run(settings);
  expect(asleep).toEqual({
    outcome: "wait",
    until: new Date(latest.slice(0, 19).concat("Z")),
  });

  const awake = await run(settings, { after: "wait" });
  expect(awake).toMatchObject({
    items: [
      { data: { time: expect.any(String) } },
      { data: { time: expect.any(String) } },
      { error: { message: expect.stringContaining("“soon” is not a date") } },
    ],
  });
});

test("a date that has passed does not wait", async () => {
  expect(await run([until("2020-01-31")])).toMatchObject({
    items: [{ data: {} }],
  });
});

test("nothing waits for longer than a year", async () => {
  expect(await run([until(inDays(400))])).toMatchObject({
    items: [
      { error: { message: expect.stringContaining("at most 365 days") } },
    ],
  });
  const { error } = wait.input.safeParse({ amount: 366, unit: "days" });
  expect(error?.issues).toMatchObject([
    { path: ["amount"], message: "A step can wait at most 365 days" },
  ]);
});
