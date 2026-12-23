import { inputItems } from "@z8x/core/node-format";
import { expect, test } from "vitest";
import wait from ".";
import { readMoment } from "./moment";

test.each([
  ["2027-01-31 09:30", "Asia/Kolkata", "2027-01-31T04:00:00.000Z"],
  ["2027-01-31", "Asia/Kolkata", "2027-01-30T18:30:00.000Z"],
  ["2027-01-31T09:30:15.250", "America/New_York", "2027-01-31T14:30:15.000Z"],
  ["2027-07-01 09:30", "America/New_York", "2027-07-01T13:30:00.000Z"],
  // Another zone does not matter to a time that names its own.
  ["2027-01-31T09:30:00Z", "Asia/Kolkata", "2027-01-31T09:30:00.000Z"],
  [" 2027-01-31 09:30 +05:30 ", "UTC", "2027-01-31T04:00:00.000Z"],
  ["2027-01-31T09:30-0300", "UTC", "2027-01-31T12:30:00.000Z"],
  // The clocks go from 02:00 to 03:00, and from 02:00 back to 01:00.
  ["2027-03-14 02:30", "America/New_York", "2027-03-14T07:30:00.000Z"],
  ["2027-11-07 01:30", "America/New_York", "2027-11-07T05:30:00.000Z"],
  ["2027-04-04 12:00", "Pacific/Auckland", "2027-04-04T00:00:00.000Z"],
])("reads %s in %s", (text, zone, expected) => {
  expect(readMoment(text, zone)?.toISOString()).toBe(expected);
});

test.each([
  "",
  "tomorrow",
  "31/01/2027",
  "2027-02-30",
  "2027-13-01",
  "2027-01-31 25:00",
])("does not guess what “%s” means", (text) => {
  expect(readMoment(text, "UTC")).toBeNull();
});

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
