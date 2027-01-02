import type { JsonObject } from "@z8x/core/contracts";
import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { referenceNames, scheduleInWords, setupOf } from "./setup";

function setup(type: string, settings: JsonObject) {
  const described = describeNodes(nodes).find((node) => node.type === type);
  if (!described) throw new Error(`There is no ${type}`);
  const names = { form: "Form", sheet: "Orders" };
  const all = setupOf(
    settings,
    described.input,
    (stepId, path) => `${names[stepId as keyof typeof names]} › ${path}`,
  );
  return Object.fromEntries(all.map(({ title, value }) => [title, value]));
}

test("references have the names of their steps", () => {
  expect(
    setup("gmail-send", {
      to: ["@<form.email>@", "shop@example.com"],
      subject: "Order @<sheet.row.Order>@",
      body: "Hello\n\nThe shop",
    }),
  ).toMatchObject({
    To: "[Form › email]\nshop@example.com",
    Subject: "Order [Orders › row.Order]",
    Body: "Hello\n\nThe shop",
  });
});

test("a spreadsheet has the name that the panel saw, not its id", () => {
  const seen = { spreadsheet: "Shop orders", tab: "Orders", columns: [] };
  const tab = { spreadsheetId: "1AbC", sheetId: "0" };
  expect(setup("google-sheets-trigger", { ...tab, seen })).toMatchObject({
    Spreadsheet: "Shop orders",
    Tab: "Orders",
  });
  expect(setup("google-sheets-trigger", tab)).toMatchObject({
    Spreadsheet: "1AbC",
    Tab: "0",
  });
});

test("the panel and the dashboard use the same comparison labels", () => {
  expect(
    setup("condition", { operator: "before", compareTo: "today" }),
  ).toMatchObject({ Operator: "Before (date)" });
  expect(
    setup("condition", {
      operator: "equals",
      asNumbers: true,
      ignoreCharacters: ",",
    }),
  ).toHaveProperty("Ignore characters", ",");
});

test("questions are sentences", () => {
  const cases: JsonObject[] = [
    { name: "Delhi", value: "@<form.city>@", operator: "equals", compareTo: 1 },
    { name: "None", value: "@<form.city>@", operator: "is_empty" },
  ];
  expect(Object.values(setup("switch", { cases }))).toEqual([
    "Delhi: [Form › city] equals 1\nNone: [Form › city] is empty",
  ]);
  const findConditions = [
    { column: "Order", operator: "equals", compareTo: "@<form.order>@" },
  ];
  const find = { action: "find", findConditions };
  expect(Object.values(setup("google-sheets", find))).toContain(
    "Order equals [Form › order]",
  );
});

test("the columns have the title that the panel gives them", () => {
  const values = { Status: "Paid" };
  const titled = (action: string) => setup("google-sheets", { action, values });
  expect(titled("add")).toHaveProperty("Match the columns", "Status: Paid");
  expect(titled("update")).toHaveProperty("Columns to update", "Status: Paid");
});

test("each entry of a list says what is set in it", () => {
  const columnFormats: JsonObject[] = [
    { column: "Price", type: "currency", bold: true },
    { column: "Status", type: "text" },
  ];
  expect(
    setup("google-sheets", { action: "format", columnFormats }),
  ).toMatchObject({
    Action: "Format Sheet",
    "Format columns":
      "Column: Price, Type: Currency, Show as: Rupees, Bold: Yes\nColumn: Status, Type: Text",
  });
});

test("what a choice hides is left out, and so is what is empty", () => {
  const wait = setup("wait", {
    mode: "for",
    amount: 2,
    unit: "days",
    until: "",
  });
  expect(wait).toEqual({
    Wait: "For some time",
    "How long": "2",
    Unit: "Days",
  });
  expect(setup("webhook-trigger", {})).toEqual({});
  // The position is hidden itself, so what depends on it is hidden too.
  const groupConditions = [
    { column: "Order", operator: "equals", compareTo: "1" },
  ];
  const kept = { position: "under-group", groupConditions };
  expect(setup("google-sheets", { action: "add", ...kept })).toHaveProperty(
    "Match all conditions",
  );
  expect(setup("google-sheets", { action: "find", ...kept })).toEqual({
    Action: "Find Rows",
    "Heading row": "1",
    "If several rows match": "Return all rows",
  });
});

test("a separator of blanks is still seen", () => {
  const line = "@<form.name>@";
  const between = (separator?: string) =>
    setup("combine-items", { line, ...(separator && { separator }) })[
      "Between the lines"
    ];
  expect(between()).toBe("A new line");
  expect(between("\n\n")).toBe("Empty lines");
  expect(between(" ")).toBe("A space");
  expect(between(", ")).toBe(", ");
});

test("a schedule is said in words", () => {
  expect(scheduleInWords("0 9 * * *")).toBe("Every day at 09:00");
  expect(scheduleInWords("30 8 * * 1")).toBe("Every Monday at 08:30");
  expect(scheduleInWords("5 * * * *")).toBe("Every hour, at minute 5");
  expect(scheduleInWords("0 9 1 * *")).toBe("0 9 1 * *");
});

test("a field has its title, a value inside it its own name", () => {
  const step = {
    ...{ id: "ai", name: "Write_answer", type: "ai", version: 1 },
    ...{ connectionId: null },
    settings: { seen: { questions: [{ id: "1a2b", title: "Phone" }] } },
  };
  const nameOf = referenceNames(
    [step],
    () => ({
      input: {},
      output: {
        properties: {
          text: { title: "AI output" },
          row: {},
          answers: { namesFrom: "seen.questions", titlesIn: "questions" },
        },
      },
    }),
    [{ name: "shop", label: "Shop" }],
  );
  expect(nameOf("ai", "text")).toBe("Write_answer › AI output");
  expect(nameOf("ai", "row.Price")).toBe("Write_answer › Price");
  expect(nameOf("ai", "answers.1a2b")).toBe("Write_answer › Phone");
  expect(nameOf("inputs", "shop")).toBe("Shop");
  expect(nameOf("gone", "text")).toBe("a deleted step");
});
