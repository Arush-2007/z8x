import { columnsInFormula } from "@z8x/core/columns";
import { COMPARE_TO_HELP } from "@z8x/core/compare";
import {
  type ColourRuleSettings,
  defineNode,
  PermanentError,
  type Shown,
  shown,
  z,
} from "@z8x/core/node-format";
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
import { problemOf } from "./formulas";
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
        field: { kind: "colour" },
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

const { element: condition } = conditions;
const { compareTo } = condition.shape;
/**
 * Without the hint about earlier steps, because a rule cannot hold their values.
 * The help text stands once below all conditions, or a rule would not fit on the
 * screen.
 */
const conditionsOfRule = z.array(
  condition.extend({
    compareTo: compareTo.meta(
      shown({
        title: "Value",
        // Otherwise Zod keeps the one from before.
        description: undefined,
        field: {
          ...(compareTo.meta() as Required<Shown>).field,
          placeholder: "Value",
        },
      }),
    ),
  }),
  "Add a condition",
);

const rule = z.object({
  /** Only for people. */
  name: z
    .string()
    .trim()
    .max(100, "Write at most 100 characters")
    .default("")
    .meta(
      shown({
        title: "Rule name (optional)",
        field: { kind: "text", placeholder: "e.g. Paid in part" },
      }),
    ),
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
            heading: "Heading row",
            formula: "Formula",
          },
          hints: {
            matching: "Choose one or more conditions.",
            every: "All rows below the heading, also new ones.",
            heading: "Only the first row of the tab.",
            formula: "For advanced rules that compare columns.",
          },
        },
      }),
    ),
  conditions: conditionsOfRule.default([]).meta(
    shown({
      title: "Match rows where…",
      description: COMPARE_TO_HELP,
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
          "As in Google Sheets, with the names of the columns in square brackets. It is checked for each row.",
        field: {
          kind: "sheet-formula",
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
        title: "Which columns",
        field: {
          kind: "list",
          itemName: "column",
          placeholder: "The whole row",
        },
      }),
    ),
  background: colour("Background"),
  textColour: colour("Text colour"),
  bold: yesNo("Bold"),
  italic: yesNo("Italic"),
  strikethrough: yesNo("Strikethrough"),
} satisfies Record<keyof ColourRuleSettings, z.ZodType>);

const input = z
  .object({
    ...tabSettings,
    rules: z
      .array(rule)
      .default([])
      .meta(
        shown({
          title: "Rules",
          field: { kind: "colour-rules" },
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
          ...columnsInFormula(rule.formula).map((name) => ({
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
    "Set rules to colour this tab. Google Sheets keeps the colours up to date as the values change.",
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
