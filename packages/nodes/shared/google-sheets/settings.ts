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
        description:
          "The first row of the tab must name the columns. The step still finds the tab when somebody renames it.",
        field: { kind: "sheet-tab" },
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
interface Named {
  name: string;
  path: (string | number)[];
}

/**
 * Reports each column that the tab did not have when a person last looked at it
 * in the panel, such as one that was renamed. Use it in `superRefine`.
 */
export function reportMissing(
  seen: SeenTab | undefined,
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
        ? `The tab has no column “${name}”. If it was renamed, choose the new name`
        : `The columns of the tab “${tab}” were not read. Reload the columns`,
    });
  }
}

export const inConditions = (conditions: { column: string }[]): Named[] =>
  conditions.map(({ column }, index) => ({
    name: column,
    path: ["conditions", index, "column"],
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
      description: "A row must fit all of them.",
      field: { kind: "row-match" },
    }),
  );

/** What a row becomes, by the names of its columns. */
export const newValues = z
  .record(
    z.string(),
    z.string("Write a value for the column"),
    "Add at least one column",
  )
  .refine(
    (values) => Object.keys(values).some((column) => column.trim() !== ""),
    "Add at least one column",
  )
  .meta(
    shown({
      title: "Match the columns",
      description:
        "A column without a value stays empty. Google reads a value as if somebody typed it, so 500 is a number. A formula is written as plain text.",
      field: { kind: "sheet-columns" },
    }),
  );

/** One row, as every Sheets node gives it. */
export const rowFields = {
  /** As the spreadsheet counts: the names are in row 1. */
  rowNumber: z.number().meta(shown({ title: "Row number" })),
  /** By column, as the spreadsheet shows them. */
  row: z
    .record(z.string(), z.string())
    .meta(shown({ title: "Row", namesFrom: "seen.columns" })),
};
/** For a node that may find no row. The number is then null. */
export const maybeRowFields = {
  ...rowFields,
  rowNumber: z
    .number()
    .nullable()
    .meta(shown({ title: "Row number" })),
};
export const noRow = { rowNumber: null, row: {} };
