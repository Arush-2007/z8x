import { isTimeZone } from "@z8x/core/triggers";
import { expect, test } from "vitest";
import { timeZones } from "./time-zones";

test("lists every time zone once, under the name people know", () => {
  const zones = timeZones("Asia/Kolkata");
  expect(zones).toEqual(expect.arrayContaining(["UTC", "Europe/Kyiv"]));
  expect(zones.filter((zone) => /Kolkata|Calcutta/.test(zone))).toEqual([
    "Asia/Kolkata",
  ]);
  expect(zones.filter((zone) => !isTimeZone(zone))).toEqual([]);
});

test("a saved time zone stays in the list", () => {
  expect(timeZones("Etc/GMT+5")).toContain("Etc/GMT+5");
});
