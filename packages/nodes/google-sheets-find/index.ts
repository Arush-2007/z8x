import { defineNode, shown, z } from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import { eachItem, tablesOf } from "../shared/google-sheets/items";
import { readTable } from "../shared/google-sheets/read-table";
import { rowsThatFit } from "../shared/google-sheets/rows";
import {
  conditions,
  inConditions,
  maybeRowFields,
  noRow,
  reportMissing,
  tabSettings,
} from "../shared/google-sheets/settings";
import { asRecord, FIRST_ROW } from "../shared/google-sheets/table";

/** Gives the rows of a tab that fit some conditions, or takes another way. */
export default defineNode({
  type: "google-sheets-find",
  version: 1,
  name: "Find Rows",
  description: "Finds the rows of a Google Sheets tab that fit",
  icon: "google-sheets.svg",
  connection,
  readTable,
  input: z
    .object({
      ...tabSettings,
      conditions: conditions.min(1, "Add at least one condition"),
      take: z
        .enum(["all", "first", "last"], "Choose which rows to take")
        .default("all")
        .meta(
          shown({
            title: "When several rows fit",
            field: {
              kind: "choice",
              names: {
                all: "Take all of them",
                first: "Take the first one",
                last: "Take the last one",
              },
            },
          }),
        ),
    })
    .superRefine(({ seen, conditions }, problems) =>
      reportMissing(seen, inConditions(conditions), problems),
    )
    .describe(
      "Continues by Found once for each row that fits, and by Not found when there is none. The first row of the tab must name the columns.",
    ),
  output: z.object(maybeRowFields),
  dashboard: {
    about: "Sheet",
    numbers: [
      {
        count: "done",
        one: "time found",
        many: "times found",
        when: { branch: "found" },
      },
      {
        count: "done",
        one: "time not found",
        many: "times not found",
        short: "not found",
        when: { branch: "not-found" },
      },
      {
        count: "items",
        one: "row found",
        many: "rows found",
        when: { branch: "found" },
      },
    ],
    lines: [
      {
        label: "Not found",
        text: "No matching row in {setting.seen.tab}",
        when: { branch: "not-found" },
        isQuiet: true,
      },
      {
        label: "Not found",
        text: "No matching row",
        when: { branch: "not-found" },
        isQuiet: true,
      },
      {
        label: "Found",
        text: "{items|row|rows} found in {setting.seen.tab}",
      },
      { label: "Found", text: "{items|row|rows} found" },
    ],
    content: {
      kind: "rows",
      field: "row",
      one: "row",
      many: "rows",
      title: "{items|row|rows} found",
      when: { branch: "found" },
    },
  },
  sideEffect: "read",
  items: "many",
  branches: ["found", "not-found"],
  branchNames: () => ({ found: "Found", "not-found": "Not found" }),
  async run({ items, connection, tools }) {
    const inputs = items.map(({ input }) => input);
    const tableOf = await tablesOf(inputs, connection, tools.http);
    return {
      items: eachItem(items, (item) => {
        const { conditions, take } = item.input;
        const table = tableOf(item.input);
        const all = rowsThatFit(table, conditions, tools.timeZone);
        const taken =
          take === "all"
            ? all
            : take === "first"
              ? all.slice(0, 1)
              : all.slice(-1);
        if (taken.length === 0) {
          return [item.output(noRow, { branch: "not-found" })];
        }
        return taken.map((index) =>
          item.output(
            {
              rowNumber: index + FIRST_ROW,
              row: asRecord(table.columns, table.rows[index] ?? []),
            },
            { branch: "found" },
          ),
        );
      }),
    };
  },
});
