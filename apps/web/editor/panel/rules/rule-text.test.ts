import type { Json } from "@z8x/core/contracts";
import type { DescribedSchema } from "@z8x/core/node-format";
import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import {
  columnsToShow,
  hasStyle,
  isColoured,
  lookInWords,
  missingColumn,
  moved,
  ruleIn,
  ruleInWords,
} from "./rule-text";

const schema = describeNodes(nodes).find(
  ({ type }) => type === "google-sheets-format",
)?.input.properties?.rules as DescribedSchema;
const words = (rule: Parameters<typeof ruleIn>[0]) =>
  ruleInWords(ruleIn(rule), schema);
const condition = (column: string, operator: string, compareTo = "") => ({
  column,
  operator,
  compareTo,
});

test("says which rows a rule is for", () => {
  expect(
    words({
      conditions: [
        condition("TOTAL", "greater_than", "0"),
        condition("PAID", "less_than", "5"),
      ],
    }),
  ).toBe("TOTAL > 0 and PAID < 5");
  expect(
    words({ conditions: [condition("No.", "contains", "TOTAL - ")] }),
  ).toBe("No. contains “TOTAL - ”");
  expect(words({ conditions: [condition("Due", "before", "today")] })).toBe(
    "Due is before the date today",
  );
  expect(words({ conditions: [condition("Due", "is_empty", "old")] })).toBe(
    "Due is empty",
  );
  expect(words({ rows: "formula", formula: '[A] - [B] <= 0 & "[C]"' })).toBe(
    'A - B <= 0 & "[C]"',
  );
  expect(words({ rows: "every" })).toBe("Every row");
  expect(words({ rows: "heading" })).toBe("Heading row");
});

test("a rule that is not filled in, or saved wrongly, breaks nothing", () => {
  const broken: Json[] = [
    null,
    [],
    "text",
    {},
    { conditions: [null, {}], columns: [1, null], background: 7, rows: "x" },
  ];
  for (const saved of broken) {
    const rule = ruleIn(saved);
    expect(ruleInWords(rule, schema)).toBe("");
    expect(ruleInWords(rule, {})).toBe("");
    expect(hasStyle(rule)).toBe(false);
    expect(missingColumn(rule, ["A"])).toBeUndefined();
  }
  expect(ruleIn({ background: "red", textColour: "#abcdef" })).toMatchObject({
    background: "",
    textColour: "#ABCDEF",
  });
});

test("finds the column that the tab does not have", () => {
  const tab = ["Total", "Paid"];
  const find = (rule: Parameters<typeof ruleIn>[0]) =>
    missingColumn(ruleIn(rule), tab);
  expect(find({ conditions: [condition("total ", "is_empty")] })).toBe(
    undefined,
  );
  expect(find({ conditions: [condition("Due", "is_empty")] })).toBe("Due");
  expect(find({ rows: "formula", formula: "[Paid] > [Due]" })).toBe("Due");
  // Not asked for the rows that it is for now.
  expect(
    find({ rows: "every", conditions: [condition("Due", "is_empty")] }),
  ).toBe(undefined);
  expect(find({ rows: "every", columns: ["Paid", "Due"] })).toBe("Due");
  // Nobody has read the columns yet.
  expect(missingColumn(ruleIn({ columns: ["Due"] }), [])).toBeUndefined();
});

test("shows the columns that matter, in the order of the tab", () => {
  const tab = ["A", "B", "C", "D", "E", "F"];
  const rule = ruleIn({
    conditions: [condition("F", "is_empty")],
    columns: ["d"],
  });
  expect(columnsToShow(rule, tab)).toEqual(["A", "B", "D", "F"]);
  expect(columnsToShow(rule, ["F"])).toEqual(["F"]);
  expect([isColoured(rule, "D"), isColoured(rule, "A")]).toEqual([true, false]);
  expect(isColoured(ruleIn({}), "A")).toBe(true);
});

test("says how it looks, and moves a rule", () => {
  expect(lookInWords(ruleIn({ background: "#b8e3ce", bold: true }))).toBe(
    "background #B8E3CE, bold",
  );
  expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
  expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
});
