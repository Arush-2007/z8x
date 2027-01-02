import type { OpenedLine } from "@z8x/adapters/postgres";
import { ANSWER_LOST, type JsonObject } from "@z8x/core/contracts";
import { asSetIn } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { contentOf } from "./content";

const seen = {
  ...{ spreadsheet: "Shop orders", tab: "Orders" },
  columns: ["Order", "Status", "Price"],
};
const line = (items: JsonObject[], rest?: Partial<OpenedLine>): OpenedLine => ({
  ...{ version: 1, way: null, isGone: false, isTooLarge: false },
  ...{ output: { kind: "full", items }, branches: null, month: null },
  ...rest,
});
const none = { output: null };

function open(
  type: string,
  lines: OpenedLine[],
  settings: JsonObject = {},
  version = 1,
) {
  const node = nodes.find(type, version);
  const content = node && asSetIn(node, settings).dashboard?.content;
  if (!content) throw new Error(`${type} has nothing to open`);
  return contentOf(lines, content, { type, version, settings });
}
/** The rows as text, with a star at each marked cell. */
function rows(type: string, lines: OpenedLine[], settings: JsonObject = {}) {
  const opened = open(type, lines, { seen, ...settings });
  if (opened.kind !== "rows") throw new Error(`It is ${opened.kind}`);
  return {
    ...opened,
    rows: opened.rows.map(({ number, cells }) =>
      [number, ...cells.map((c) => `${c.value}${c.isMarked ? "*" : ""}`)].join(
        " ",
      ),
    ),
  };
}
// Postgres gives the columns in an order of its own.
const row = (rowNumber: number, status: string) => ({
  ...{ rowNumber, row: { Price: "₹200", Order: "Z-1", Status: status } },
});

test("the runs of one look stand in one table, with the changed cells", () => {
  const change = (columns: string[]) => ({
    ...{ change: "changed", changedColumns: columns },
  });
  expect(
    rows("google-sheets-trigger", [
      line([{ ...row(7, "New"), ...change(["Status"]) }]),
      line([{ ...row(9, "Sent"), ...change(["Status", "Price"]) }]),
    ]),
  ).toMatchObject({
    ...{ spreadsheet: "Shop orders", tab: "Orders", count: 2 },
    columns: ["Order", "Status", "Price"],
    rows: ["7 Z-1 New* ₹200", "9 Z-1 Sent* ₹200*"],
    markedColumns: ["Status", "Price"],
  });
});

test("a new row is marked whole, and of an updated one what was written", () => {
  const added = line([
    { ...row(3, "New"), change: "added", changedColumns: [] },
  ]);
  expect(rows("google-sheets-trigger", [added])).toMatchObject({
    rows: ["3 Z-1* New* ₹200*"],
    markedColumns: [],
  });
  const add = rows("google-sheets", [line([row(3, "New")])], { action: "add" });
  expect(add.rows).toEqual(["3 Z-1* New* ₹200*"]);
  const updated = line([row(3, "Sent")], {
    way: "updated",
    branches: ["updated"],
  });
  // The person may have written the name of the column in another way.
  const update = { action: "update", values: { status: "Sent" } };
  expect(rows("google-sheets", [updated], update).rows).toEqual([
    "3 Z-1 Sent* ₹200",
  ]);
});

test("only the rows that took the way of the line are shown", () => {
  const items = [row(3, "New"), { rowNumber: null, row: {} }];
  const branches = ["found", "not-found"];
  const found = line(items, { way: "found", branches });
  expect(rows("google-sheets", [found], { action: "find" }).rows).toEqual([
    "3 Z-1 New ₹200",
  ]);
});

test("a table has at most 100 rows, and says how many there are", () => {
  const all = Array.from({ length: 120 }, (_, n) => row(n, "New"));
  const opened = rows("google-sheets", [line(all, { way: "found" })], {
    action: "find",
  });
  expect([opened.rows.length, opened.count]).toEqual([100, 120]);
});

test("a question with several answers has all of them", () => {
  const responses = { Name: "Asha", Topics: ["Price", "Delivery"], Age: null };
  expect(open("google-form", [line([{ responses }])])).toEqual({
    kind: "fields",
    count: 1,
    records: [
      [
        { name: "Name", value: "Asha" },
        { name: "Topics", value: "Price, Delivery" },
        { name: "Age", value: "" },
      ],
    ],
  });
});

test("the answers to a form have its questions as names, in their order", () => {
  const questions = [
    { id: "9z", title: "Name" },
    { id: "1a", title: "Phone" },
    { id: "5c", title: "Phone (2)" },
  ];
  const answer = (name: string) => ({
    answers: { "1a": "98", "5c": "", "9z": name },
    questions,
  });
  const opened = open(
    "google-form",
    [line([answer("Asha"), answer("Tara")]), line([answer("Udo")])],
    {},
    2,
  );
  const named = (name: string) => [
    { name: "Name", value: name },
    { name: "Phone", value: "98" },
    { name: "Phone (2)", value: "" },
  ];
  expect(opened).toEqual({
    kind: "fields",
    count: 3,
    records: [named("Asha"), named("Tara"), named("Udo")],
  });
});

test("it says why there is nothing to show", () => {
  const gone = line([], { ...none, isGone: true, month: "2026-10" });
  expect(open("ai", [gone])).toEqual({
    kind: "gone",
    month: "2026-10",
  });
  expect(open("ai", [line([], { ...none, isTooLarge: true })])).toEqual({
    kind: "too-large",
  });
  expect(open("ai", [line([{ [ANSWER_LOST]: true }])])).toEqual({
    kind: "lost",
  });
  // What is left of several runs is still shown.
  expect(open("ai", [gone, line([{ text: "Hello" }])])).toEqual({
    kind: "text",
    texts: ["Hello"],
  });
});

test("what a step calculated stands in the order of its settings, and in no row", () => {
  const row = { "Number of rows": "2", "Total of Price": "90", Status: "New" };
  const settings = {
    action: "calculate",
    calculations: [{ how: "total", column: "Price" }],
    eachOf: "Status",
  };
  const item = { rowNumber: null, row, result: "calculated" };
  const way = { branches: ["calculated"], way: "calculated" };
  expect(rows("google-sheets", [line([item], way)], settings)).toMatchObject({
    columns: ["Status", "Total of Price", "Number of rows"],
    rows: [" New 90 2"],
  });
});
