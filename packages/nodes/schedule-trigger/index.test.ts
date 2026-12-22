import { expect, test } from "vitest";
import schedule from "./index";

const read = (settings: unknown) => {
  const { start } = schedule;
  if (start?.kind !== "schedule") throw new Error("It is a schedule");
  return start.schedule(schedule.input.parse(settings));
};

test("names a time zone only if the customer chose one", () => {
  expect(read({ cron: " 0 9 * * 1 " })).toEqual({ cron: "0 9 * * 1" });
  expect(read({ cron: "0 9 * * 1", timeZone: "" })).toEqual({
    cron: "0 9 * * 1",
  });
  expect(read({ cron: "0 9 * * 1", timeZone: "Asia/Kolkata" })).toEqual({
    cron: "0 9 * * 1",
    timeZone: "Asia/Kolkata",
  });
});

test("refuses a wrong number of parts and an unknown time zone", () => {
  for (const cron of ["", "0 9 * *", "0 0 9 * * 1"]) {
    expect(() => read({ cron })).toThrow("five parts");
  }
  expect(() => read({ cron: "0 9 * * 1", timeZone: "Mars/Base" })).toThrow(
    "Choose a time zone",
  );
});
