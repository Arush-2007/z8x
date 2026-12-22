import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { problemsWith } from "./check";

const check = (type: string, settings: Parameters<typeof problemsWith>[1]) => {
  const node = nodes.find(type, 1);
  if (!node) throw new Error(`There is no ${type}`);
  return problemsWith(node, settings);
};

test("gives the node's own words, with the place", () => {
  expect(check("http-request", { method: "GET", url: "example.com" })).toEqual([
    {
      setting: "url",
      message: "The web address must start with https:// or http://",
    },
  ]);
});

test("refuses a schedule that can never start", () => {
  expect(check("schedule-trigger", { cron: "0 9 * * 1" })).toEqual([]);
  for (const cron of ["99 9 * * *", "0 0 31 2 *", "a b c d e"]) {
    expect(check("schedule-trigger", { cron }), cron).toEqual([
      {
        setting: null,
        message: expect.stringContaining("That schedule isn’t valid"),
      },
    ]);
  }
});
