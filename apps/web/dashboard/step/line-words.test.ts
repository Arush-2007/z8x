import type { JsonObject } from "@z8x/core/contracts";
import { asSetIn } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { type LineSource, wordsOf } from "./line-words";

const start = new Date("2026-12-23T03:30:00Z");
const seen = { spreadsheet: "Shop orders", tab: "Orders" };

function said(
  type: string,
  line: Partial<LineSource["line"]> = {},
  settings: JsonObject = {},
  runName: string | null = "Z-1122",
) {
  const node = nodes.find(type, 1);
  if (!node) throw new Error(`There is no ${type}`);
  const source: LineSource = {
    line: {
      ...{ status: "succeeded", way: null, items: 1, arrived: 1, kept: null },
      ...{ error: null, startedAt: start, finishedAt: start, worked: 0 },
      ...line,
    },
    node: asSetIn(node, settings),
    settings,
    branchName: (id) => node.branchNames?.(settings)[id] ?? id,
    timeZone: "Asia/Kolkata",
  };
  return wordsOf(source, runName);
}
const after = (minutes: number) => new Date(start.getTime() + minutes * 60_000);

test("a line goes on with the name of its run, or stands beside it", () => {
  expect(said("condition", { way: "true" })).toMatchObject({
    label: "Routed",
    text: "Z-1122 went to True",
    look: "good",
  });
  expect(
    said("google-sheets", { kept: { rowNumber: 1418 } }, { seen }),
  ).toMatchObject({
    label: "Added",
    text: "Z-1122 · Row 1418 added to Orders",
  });
  // An email has its run beside it.
  const kept = { to: "asha@example.com", subject: "Your order" };
  expect(said("gmail-send", { kept }, {}, null)).toMatchObject({
    text: "asha@example.com",
    below: "Your order",
  });
});

test("one row, and several", () => {
  const find = { action: "find", seen };
  const found = { way: "found" };
  expect(said("google-sheets", { ...found, items: 1200 }, find).text).toBe(
    "Z-1122 · 1,200 rows found in Orders",
  );
  expect(said("google-sheets", found, find).text).toBe(
    "Z-1122 · 1 row found in Orders",
  );
  expect(said("remember", { items: 3, arrived: 12 }).text).toBe(
    "Z-1122 · 3 new, 9 seen before",
  );
});

test("a line leaves out what is not known", () => {
  // Nobody can tell which tab a filled in reference meant.
  const byValue = { action: "delete", sheetId: "@<form.tab>@" };
  expect(said("google-sheets", { items: 2 }, byValue).text).toBe(
    "Z-1122 · 2 rows deleted",
  );
  expect(said("google-sheets", {}, {}).text).toBe("Z-1122 · 1 row added");
});

test("nothing done is grey, going on is amber, and failed is red", () => {
  const find = { action: "find", seen };
  expect(said("google-sheets", { way: "not-found" }, find)).toEqual({
    label: "Not found",
    text: "Z-1122 · No matching row in Orders",
    below: null,
    look: "quiet",
  });
  const kept = { status: 404, url: "https://example.com/stock" };
  const error = "404: Not found";
  const http = { method: "GET" };
  expect(said("http-request", { way: "failed", kept, error }, http)).toEqual({
    label: "404",
    text: "Z-1122 · GET https://example.com/stock answered 404",
    below: "Failed · Workflow continued",
    look: "wentOn",
  });
  expect(
    said("google-sheets", { status: "failed", items: 0, error }, { seen }),
  ).toEqual({
    label: "Failed",
    text: "Z-1122 failed",
    below: error,
    look: "failed",
  });
});

test("a line says how long a person took", () => {
  const approved = { way: "approved", kept: { answer: "approved" } };
  const text = (minutes: number) =>
    said("approval", { ...approved, finishedAt: after(minutes) }).text;
  expect(text(45)).toBe("Z-1122 approved after 45 minutes");
  expect(text(120)).toBe("Z-1122 approved after 2 hours");
  expect(text(61)).toBe("Z-1122 approved after 1 hour 1 minute");
  expect(text(2 * 24 * 60 + 59)).toBe("Z-1122 approved after 2 days");
  const expired = { way: "rejected", kept: { answer: "expired" } };
  expect(said("approval", expired, { days: 2 })).toMatchObject({
    label: "Expired",
    look: "quiet",
  });
});

test("times are those of the workspace", () => {
  expect(
    said("schedule-trigger", { kept: { time: start.toISOString() } }).text,
  ).toBe("Z-1122 started for the 09:00 schedule");
  expect(said("wait", { finishedAt: after(24 * 60) }).text).toBe(
    "Z-1122 waited 1 day, until 24 Dec, 09:00",
  );
});
