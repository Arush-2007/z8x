import {
  type InputItem,
  PermanentError,
  shown,
  z,
} from "@z8x/core/node-format";
import {
  conditions,
  inConditions,
  inValues,
  newValues,
  reportMissing,
  rowFields,
  tabSettings,
} from "../shared/google-sheets/settings";
import { columnAt, isBlank } from "../shared/google-sheets/table";
import { asTyped } from "../shared/google-sheets/typed";

/** What a person sets in Add Row. */
export const input = z
  .object({
    ...tabSettings,
    position: z
      .enum(["bottom", "under-group"], "Choose where the row goes")
      .default("bottom")
      .meta(
        shown({
          title: "Position",
          description:
            "Bottom: below the last row. Under group: directly below the last row that fits your conditions, or at the bottom when none fits.",
          field: {
            kind: "choice",
            names: { bottom: "Bottom", "under-group": "Under group" },
          },
        }),
      ),
    conditions: conditions
      .min(1, "Add a condition that says which group")
      .optional()
      .meta(
        shown({
          title: "The group is where…",
          description:
            "A row must fit all of them, such as “Vehicle number equals” the number from an earlier step.",
          field: {
            kind: "row-match",
            showWhen: { setting: "position", values: ["under-group"] },
          },
        }),
      ),
    emptyRowAbove: z
      .boolean()
      .default(false)
      .meta(
        shown({
          title: "Empty row above",
          description:
            "Leaves a row empty above a row that goes to the bottom, to keep groups apart. A row that joins a group gets none.",
          field: { kind: "yes-no" },
        }),
      ),
    values: newValues,
    numbering: z
      .array(
        z.object({
          column: z
            .string("Choose a column")
            .trim()
            .min(1, "Choose a column")
            .meta(shown({ title: "Column", field: { kind: "sheet-column" } })),
          first: z.coerce
            .string("Write the first number")
            .trim()
            .regex(/^\d{1,15}$/, "The first number must be a whole number")
            .default("1")
            .meta(
              shown({
                title: "First number",
                description:
                  "For a column without any number yet. No later number is below it.",
                field: { kind: "text", placeholder: "1" },
              }),
            ),
        }),
        "Add a column to number",
      )
      .default([])
      .meta(
        shown({
          title: "Number the row",
          description:
            "Writes the next number into a column, such as an invoice number: one more than the highest one there at that moment, however the rows are sorted.",
          field: { kind: "list", itemName: "column" },
        }),
      ),
  })
  .superRefine((settings, problems) => {
    const { seen, position, conditions, values, numbering } = settings;
    const isInGroup = position === "under-group";
    if (isInGroup && !conditions) {
      problems.addIssue({
        code: "custom",
        path: ["conditions"],
        message: "Add a condition that says which group",
      });
    }
    const named = isInGroup ? inConditions(conditions ?? []) : [];
    for (const [index, { column }] of numbering.entries()) {
      const path = ["numbering", index, "column"];
      named.push({ name: column, path });
      const isWritten = Object.entries(values).some(
        ([name, value]) => value !== "" && plain(name) === plain(column),
      );
      if (!isWritten) continue;
      problems.addIssue({
        code: "custom",
        path,
        message: `This step numbers “${column}”, so leave it empty in the columns to match`,
      });
    }
    reportMissing(seen, [...named, ...inValues(values)], problems);
  })
  .describe(
    "Adds a row to a tab. The first row of the tab must name the columns, beginning in column A. A column that you leave out stays empty.",
  );
export const output = z.object(rowFields);
export type Output = z.infer<typeof output>;
export type Item = InputItem<z.infer<typeof input>, Output>;

const plain = (name: string) => name.trim().toLowerCase();

/**
 * Null for a column that the step does not name.
 *
 * @param rows what the tab holds, with the rows that were added before this one
 */
export function rowOf(
  columns: string[],
  { values, numbering }: Item["input"],
  rows: readonly string[][],
): (string | null)[] {
  const row: (string | null)[] = columns.map(() => null);
  for (const [name, value] of Object.entries(values)) {
    if (name.trim() === "") continue;
    row[columnAt(columns, name)] = asTyped(value);
  }
  // An empty row cannot be found again, and the next one would take its place.
  if (isBlank(row.map((cell) => cell?.trim() ?? ""))) {
    throw new PermanentError("Every value is empty, so there is no row to add");
  }
  for (const { column, first } of numbering) {
    const at = columnAt(columns, column);
    row[at] = String(Math.max(Number(first), highestIn(rows, at) + 1));
  }
  return row;
}

/** The highest whole number in a column. Other texts do not count. */
function highestIn(rows: readonly string[][], column: number): number {
  let highest = 0;
  for (const cells of rows) {
    const cell = cells[column]?.trim() ?? "";
    if (/^\d{1,15}$/.test(cell)) highest = Math.max(highest, Number(cell));
  }
  return highest;
}
