import { defineNode, PermanentError, shown, z } from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import { eachGroup, noSuchTab } from "../shared/google-sheets/items";
import { readTable } from "../shared/google-sheets/read-table";
import {
  conditions,
  inConditions,
  reportMissing,
  tabSettings,
} from "../shared/google-sheets/settings";
import {
  GoogleRefusal,
  Spreadsheet,
} from "../shared/google-sheets/spreadsheet";
import { tableOf } from "../shared/google-sheets/table";
import { columnsIn, problemOf } from "./formulas";
import { areSame, isOurs, type Rule, ruleFor } from "./rules";

const colour = (title: string) =>
  z
    .string()
    .trim()
    .regex(/^(#[0-9a-f]{6})?$/i, "Write a colour like #FCE8B2")
    .default("")
    .meta(
      shown({
        title,
        field: { kind: "text", placeholder: "#FCE8B2" },
      }),
    );
const yesNo = (title: string) =>
  z
    .boolean()
    .default(false)
    .meta(shown({ title, field: { kind: "yes-no" } }));
const onlyFor = (rows: Rule["rows"]) => ({
  showWhen: { setting: "rows", values: [rows] },
});

const rule = z.object({
  rows: z
    .enum(
      ["matching", "every", "heading", "formula"],
      "Choose which rows the rule is for",
    )
    .default("matching")
    .meta(
      shown({
        title: "Which rows",
        field: {
          kind: "choice",
          names: {
            matching: "Rows that match",
            every: "Every row",
            heading: "The heading row",
            formula: "Rows where a formula is true",
          },
        },
      }),
    ),
  conditions: conditions.default([]).meta(
    shown({
      title: "Match rows where…",
      description: "A row must fit all of them.",
      field: { kind: "row-match", ...onlyFor("matching") },
    }),
  ),
  formula: z
    .string()
    .trim()
    .default("")
    .meta(
      shown({
        title: "Formula",
        description:
          "As in Google Sheets, with the names of the columns in square brackets.",
        field: {
          kind: "text",
          placeholder: "[TOTAL AMOUNT] - [PAID AMOUNT] <= 0",
          ...onlyFor("formula"),
        },
      }),
    ),
  columns: z
    .array(
      z
        .string("Choose a column")
        .trim()
        .min(1, "Choose a column")
        .meta(shown({ title: "Column", field: { kind: "sheet-column" } })),
    )
    .default([])
    .meta(
      shown({
        title: "Only these columns",
        description: "Leave it empty for the whole row.",
        field: { kind: "list", itemName: "column" },
      }),
    ),
  background: colour("Background colour"),
  textColour: colour("Text colour"),
  bold: yesNo("Bold"),
  italic: yesNo("Italic"),
  strikethrough: yesNo("Strikethrough"),
});

const input = z
  .object({
    ...tabSettings,
    rules: z
      .array(rule)
      .default([])
      .meta(
        shown({
          title: "Rules",
          description:
            "The first rule that fits a row decides how it looks. Without any, the step takes its rules out of the tab.",
          field: { kind: "list", itemName: "rule" },
        }),
      ),
  })
  .superRefine(({ seen, rules }, problems) => {
    for (const [index, rule] of rules.entries()) {
      const report = (path: (string | number)[], message: string) =>
        problems.addIssue({
          code: "custom",
          path: ["rules", index, ...path],
          message,
        });
      const named = rule.columns.map((name, n) => ({
        name,
        path: ["columns", n] as (string | number)[],
      }));
      if (rule.rows === "matching") {
        named.push(...inConditions(rule.conditions));
        if (rule.conditions.length === 0) {
          report(["conditions"], "Add a condition, or choose “Every row”");
        }
        for (const [n, condition] of rule.conditions.entries()) {
          const problem = problemOf(condition);
          if (problem) report(["conditions", n, "compareTo"], problem);
        }
      }
      if (rule.rows === "formula") {
        named.push(
          ...columnsIn(rule.formula).map((name) => ({
            name,
            path: ["formula"],
          })),
        );
        if (rule.formula.replace(/^=/, "").trim() === "") {
          report(["formula"], "Write a formula");
        }
      }
      reportMissing(
        seen,
        named.map(({ name, path }) => ({
          name,
          path: ["rules", index, ...path],
        })),
        problems,
      );
      const { background, textColour, bold, italic, strikethrough } = rule;
      if (!(background || textColour || bold || italic || strikethrough)) {
        report(["background"], "Choose a colour, or how the text looks");
      }
    }
  })
  .describe(
    "Colours a tab by rules, such as “Paid is greater than 0”. The rules stay in the tab, and Google applies them to every row at once, also when somebody changes a value by hand. Rules that people made in Google Sheets are left alone.",
  );

/**
 * Keeps the rules of a tab as the settings say. When they are already there, it
 * only looks, so it may stand in a workflow that runs often.
 */
export default defineNode({
  type: "google-sheets-format",
  version: 1,
  name: "Format Sheet",
  description: "Colours the rows of a Google Sheets tab by rules",
  icon: "google-sheets.svg",
  connection,
  readTable,
  input,
  output: z.object({
    rules: z.number().meta(shown({ title: "Number of rules" })),
    result: z
      .enum(["changed", "already there"])
      .meta(shown({ title: "Result" })),
  }),
  // The rules belong to the whole tab, so a value of one item has no place there.
  neverFilled: ["rules"],
  dashboard: {
    about: "Sheet",
    output: { rules: "value", result: "value" },
    lines: [
      {
        label: "Checked",
        text: "Colours already right in {setting.seen.tab}",
        when: { kept: "result", is: "already there" },
        isQuiet: true,
      },
      {
        label: "Checked",
        text: "Colours already right",
        when: { kept: "result", is: "already there" },
        isQuiet: true,
      },
      {
        label: "Formatted",
        text: "{rules|rule|rules} set in {setting.seen.tab}",
      },
      { label: "Formatted", text: "{rules|rule|rules} set" },
    ],
  },
  sideEffect: "write",
  // It looks again first, and does nothing if the rules are there.
  ifUnsure: "resend",
  atOnce: 100,
  run: ({ items, connection, tools }) =>
    eachGroup(
      items,
      ({ spreadsheetId, sheetId }) => `${spreadsheetId}:${sheetId}`,
      async (group, { spreadsheetId, sheetId, rules }) => {
        const spreadsheet = new Spreadsheet(
          spreadsheetId,
          tools.http,
          connection,
        );
        const result = await format(spreadsheet, sheetId, rules);
        return {
          items: group.map((item) =>
            item.output({ rules: rules.length, result }),
          ),
          // No value has changed.
          changed: [],
        };
      },
    ),
});

async function format(
  spreadsheet: Spreadsheet,
  sheetId: number,
  rules: Rule[],
): Promise<"changed" | "already there"> {
  const [tab, [heading]] = await Promise.all([
    spreadsheet.colourRules(sheetId),
    spreadsheet
      .read([{ sheetId, startRowIndex: 0, endRowIndex: 1 }])
      .catch((error) => {
        // The tab is gone, and the other request says so.
        if (error instanceof GoogleRefusal && error.status === 400) return [];
        throw error;
      }),
  ]);
  if (!tab) throw noSuchTab();
  const { columns } = tableOf(heading?.values ?? []);
  if (columns.length === 0 && rules.length > 0) {
    throw new PermanentError("The first row of the tab must name the columns");
  }
  const wanted = rules.map((rule) =>
    ruleFor(rule, { sheetId, columns, rowCount: tab.rowCount }),
  );
  const ours = tab.rules.flatMap((rule, place) => (isOurs(rule) ? place : []));
  const now = tab.rules.filter(isOurs);
  if (areSame(now, wanted)) return "already there";

  const removed = await spreadsheet.replaceColourRules(sheetId, {
    remove: ours,
    // Above those that people made, unless somebody has moved ours.
    at: ours[0] ?? 0,
    add: wanted,
  });
  if (!removed.every(isOurs)) {
    throw new PermanentError(
      "Somebody changed the rules of this tab at the same moment, and one of theirs may be gone. Look under “Conditional formatting” in Google Sheets",
    );
  }
  return "changed";
}
