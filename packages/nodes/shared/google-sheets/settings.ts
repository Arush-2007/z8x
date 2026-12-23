import { comparison } from "@z8x/core/compare";
import { shown, z } from "@z8x/core/node-format";

/** Google's ids are 44 characters today. Part of an address is never this long. */
const ID = /^[\w-]{20,}$/;
const ADDRESS =
  /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/;

const idIn = (text: string) => ADDRESS.exec(text)?.[1] ?? text;

/** Which tab of which spreadsheet. Every Sheets node begins with these two. */
export const tabSettings = {
  /** The whole address is taken too, because that is what people copy. */
  spreadsheetId: z
    .string("Choose a spreadsheet")
    .trim()
    .refine(
      (text) => ID.test(idIn(text)),
      "Paste the address of the spreadsheet, or its id",
    )
    .transform(idIn)
    .meta(
      shown({
        title: "Spreadsheet",
        description: "Paste the address of the spreadsheet from your browser.",
        field: {
          kind: "text",
          placeholder: "https://docs.google.com/spreadsheets/d/...",
        },
      }),
    ),
  /** Google's own number of the tab, which stays when somebody renames it. */
  sheetId: z.coerce
    .string("Choose a tab")
    .trim()
    .regex(/^\d{1,10}$/, "The tab must be the number after “gid=”")
    .transform(Number)
    .meta(
      shown({
        title: "Tab",
        description:
          "Open the tab in your browser, and copy the number after “gid=” in the address. It stays the same when the tab is renamed.",
        field: { kind: "text", placeholder: "0" },
      }),
    ),
};

const { value: _the_cell, ...question } = comparison.shape;

/** What must hold for a row, such as “Status equals New”. */
export const conditions = z
  .array(
    z.object({
      column: z
        .string("Write the name of a column")
        .trim()
        .min(1, "Write the name of a column")
        .meta(
          shown({
            title: "Column",
            description: "The name in the first row of the tab.",
            field: { kind: "text", placeholder: "Status" },
          }),
        ),
      ...question,
    }),
    "Add a condition",
  )
  .meta(
    shown({
      title: "Conditions",
      description: "A row must fit all of them.",
      field: { kind: "list", itemName: "condition" },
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
      title: "Values",
      description:
        "The name of a column, and what to write into it. Google reads a value as if somebody typed it, so 500 is a number. A formula is written as plain text.",
      field: { kind: "name-and-value", placeholder: "Status" },
    }),
  );

/** One row, as every Sheets node gives it. */
export const rowFields = {
  /** As the spreadsheet counts: the names are in row 1. */
  rowNumber: z.number().meta(shown({ title: "Row number" })),
  /** By column, as the spreadsheet shows them. */
  row: z.record(z.string(), z.string()).meta(shown({ title: "Row" })),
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
