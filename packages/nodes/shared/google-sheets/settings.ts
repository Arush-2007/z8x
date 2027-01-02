import { findColumn } from "@z8x/core/columns";
import { comparison } from "@z8x/core/compare";
import { type SeenTab, shown, z } from "@z8x/core/node-format";

/** Google's ids are 44 characters today. */
const ID = /^[\w-]{20,}$/;

/** Which tab of which spreadsheet. Every Sheets node begins with these. */
export const tabSettings = {
  spreadsheetId: z
    .string("Choose a spreadsheet")
    .trim()
    .regex(ID, "Choose a spreadsheet")
    .meta(
      shown({
        title: "Spreadsheet",
        field: {
          kind: "google-sheet",
          tabSetting: "sheetId",
          headingSetting: "headingRow",
          seenSetting: "seen",
        },
      }),
    ),
  /** Google's own number of the tab, which stays when somebody renames it. */
  sheetId: z.coerce
    .string("Choose a tab")
    .trim()
    .regex(/^\d{1,10}$/, "Choose a tab")
    .transform(Number)
    .meta(
      shown({
        title: "Tab",
        description: "The step still finds the tab when somebody renames it.",
        field: { kind: "sheet-tab" },
      }),
    ),
  headingRow: z.coerce
    .number("Write the number of the row with the column names")
    .int("The heading row must be a whole number")
    .min(1, "The first row of a tab is 1")
    .max(100, "The heading row can be at most row 100")
    .default(1)
    .meta(
      shown({
        title: "Heading row",
        description: "The row that names the columns.",
        field: { kind: "stepper", inline: true, group: "Options" },
      }),
    ),
  /** Only for the panel. A step always reads the columns as they are now. */
  seen: z
    .object({
      spreadsheet: z.string(),
      tab: z.string(),
      columns: z.array(z.string()).nullable(),
      connectionId: z.string(),
    } satisfies Record<keyof SeenTab, z.ZodType>)
    .optional(),
};

/** A column that a setting names, and where that is, such as `["values", "Name"]`. */
export interface Named {
  name: string;
  path: (string | number)[];
}

/**
 * Reports each column that the tab did not have when a person last looked at it
 * in the panel, such as one that was renamed. Use it in `superRefine`.
 */
export function reportMissing(
  { seen, headingRow }: { seen?: SeenTab | undefined; headingRow: number },
  named: Named[],
  problems: Pick<z.core.$RefinementCtx, "addIssue">,
): void {
  // Nobody has looked yet, or the tab is missing too, which is reported by itself.
  if (!seen?.tab) return;
  const { tab, columns } = seen;
  for (const { name, path } of named) {
    if (name.trim() === "" || (columns && findColumn(columns, name) !== -1))
      continue;
    problems.addIssue({
      code: "custom",
      path,
      message: columns
        ? // Another row than the first may be a mistake, and then names cells of a row.
          headingRow === 1
          ? `The tab has no column “${name}”. If it was renamed, choose the new name`
          : `The column names are read from row ${headingRow}, and “${name}” is not there. Change the heading row in Options, or choose another column`
        : `The columns of the tab “${tab}” were not read. Reload the columns`,
    });
  }
}

/** @param setting the name of the setting that holds them */
export const inConditions = (
  conditions: { column: string }[],
  setting: string,
): Named[] =>
  conditions.map(({ column }, index) => ({
    name: column,
    path: [setting, index, "column"],
  }));

export const inValues = (values: Record<string, string>): Named[] =>
  Object.keys(values).map((name) => ({ name, path: ["values", name] }));

const { value: _the_cell, ...question } = comparison.shape;

/** What must hold for a row, such as “Status equals New”. */
export const conditions = z
  .array(
    z.object({
      column: z
        .string("Choose a column")
        .trim()
        .min(1, "Choose a column")
        .meta(shown({ title: "Column", field: { kind: "sheet-column" } })),
      ...question,
    }),
    "Add a condition",
  )
  .meta(
    shown({
      title: "Match rows where…",
      field: { kind: "row-match" },
    }),
  );

/** One row, as every Sheets node gives it. */
export const rowFields = {
  /** As the spreadsheet counts: the first row of the tab is 1. */
  rowNumber: z.number().meta(shown({ title: "Row number" })),
  /** By column. Numbers come without their format, such as 5000 for `₹ 5,000`. */
  row: z
    .record(z.string(), z.string())
    .meta(shown({ title: "Row", namesFrom: "seen.columns" })),
};
