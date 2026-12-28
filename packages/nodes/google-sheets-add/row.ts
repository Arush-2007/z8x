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
  })
  .superRefine(({ seen, position, conditions, values }, problems) => {
    const isInGroup = position === "under-group";
    if (isInGroup && !conditions) {
      problems.addIssue({
        code: "custom",
        path: ["conditions"],
        message: "Add a condition that says which group",
      });
    }
    const named = isInGroup ? inConditions(conditions ?? []) : [];
    reportMissing(seen, [...named, ...inValues(values)], problems);
  })
  .describe(
    "Adds a row to a tab. The first row of the tab must name the columns, beginning in column A. A column that you leave out stays empty.",
  );
export const output = z.object(rowFields);
export type Output = z.infer<typeof output>;
export type Item = InputItem<z.infer<typeof input>, Output>;

/** Null for a column that the step does not name. */
export function rowOf(
  columns: string[],
  values: Record<string, string>,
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
  return row;
}
