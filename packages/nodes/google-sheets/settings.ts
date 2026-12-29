import { columnsInFormula } from "@z8x/core/columns";
import {
  type Field,
  type InputItem,
  type RunArgs,
  type SeenTab,
  type Shown,
  type ShowWhen,
  shown,
  z,
} from "@z8x/core/node-format";
import type { connection } from "../shared/google-sheets/connection";
import {
  conditions,
  inConditions,
  inValues,
  type Named,
  reportMissing,
  rowFields,
  tabSettings,
} from "../shared/google-sheets/settings";
import { problemOf } from "./formulas";

export const ACTIONS = {
  add: "Add row",
  find: "Find rows",
  update: "Update row",
  delete: "Delete row",
  format: "Format sheet",
};
export type ActionName = keyof typeof ACTIONS;

const onlyFor = (...values: ActionName[]): { showWhen: ShowWhen } => ({
  showWhen: { setting: "action", values },
});
const when = (setting: string, ...values: string[]) => ({
  showWhen: { setting, values },
});

const column = z
  .string("Choose a column")
  .trim()
  .min(1, "Choose a column")
  .meta(shown({ title: "Column", field: { kind: "sheet-column" } }));
const yesNo = (title: string, more: Partial<Shown> = {}) =>
  z
    .boolean()
    .default(false)
    .meta(shown({ title, field: { kind: "yes-no" }, ...more }));
/** The panel begins such a list with one entry. */
const least = { minItems: 1 };
/**
 * Conditions that count only while the panel shows them. So they may be missing,
 * and `CHECKS` tells when some are needed.
 */
const conditionsFor = (title: string, field: Partial<Field>) =>
  conditions.default([]).meta({
    ...shown({ title, field: { ...field, kind: "row-match" } as Field }),
    ...least,
  });

// -------------------------------------------------------------- Adding a row

const serialNumber = z.object({
  column,
  start: z.coerce
    .string("Write the number to start at")
    .trim()
    .regex(/^\d{1,15}$/, "The number to start at must be a whole number")
    .default("1")
    .meta(
      shown({
        title: "Start at",
        description:
          "Each row gets one more than the highest number in the column, and never less than this.",
        field: { kind: "text", placeholder: "1" },
      }),
    ),
  digits: z.coerce
    .string("Write how many digits")
    .trim()
    .regex(/^(|[1-9]|1[0-5])$/, "The digits must be a number from 1 to 15")
    .default("")
    .meta(
      shown({
        title: "Digits",
        description: "4 gives 0001. Empty gives 1.",
        field: { kind: "text", placeholder: "1" },
      }),
    ),
});

const forAdd = {
  values: z
    .record(z.string(), z.string("Write a value for the column"))
    .default({})
    .meta(
      shown({
        title: "Configure columns",
        field: { kind: "sheet-columns", ...onlyFor("add", "update") },
      }),
    ),
  serialNumbers: z
    .array(serialNumber)
    .default([])
    .meta(
      shown({
        title: "Serial number",
        description: "One more than the highest number in this column.",
        field: { kind: "list", itemName: "column", ...onlyFor("add") },
      }),
    ),
  position: z
    .enum(["bottom", "under-group"], "Choose where the row goes")
    .default("bottom")
    .meta(
      shown({
        title: "Position",
        description:
          "Bottom: below the last row of the tab. Under a group: below the last row of the group, or at the bottom if the group is new.",
        field: {
          kind: "choice",
          names: { bottom: "Bottom", "under-group": "Under a group" },
          ...onlyFor("add"),
        },
      }),
    ),
  groupConditions: conditionsFor("Group", when("position", "under-group")),
};

// ------------------------------------------- Finding, changing and deleting

const forFind = {
  rows: z
    .enum(["every", "matching"], "Choose which rows to find")
    .default("every")
    .meta(
      shown({
        title: "Which rows",
        field: {
          kind: "choice",
          names: { every: "Every row", matching: "Rows that match" },
          ...onlyFor("find"),
        },
      }),
    ),
  findConditions: conditionsFor("Rows that match", when("rows", "matching")),
  take: z
    .enum(["all", "first", "last", "highest"], "Choose which rows to take")
    .default("all")
    .meta(
      shown({
        title: "If several match",
        description:
          "Highest number: the row with the highest number in a column, such as the job number.",
        field: {
          kind: "choice",
          names: {
            all: "All",
            first: "First",
            last: "Last",
            highest: "Highest number",
          },
          ...when("rows", "matching"),
        },
      }),
    ),
  highestIn: z
    .string("Choose the column with the numbers")
    .trim()
    .default("")
    .meta(
      shown({
        title: "Highest number in",
        field: { kind: "sheet-column", ...when("take", "highest") },
      }),
    ),
};

const forUpdate = {
  updateConditions: conditionsFor("Which row", onlyFor("update")),
  ifSeveralToUpdate: z
    .enum(["stop", "first", "all"], "Choose what to do if several match")
    .default("stop")
    .meta(
      shown({
        title: "If several match",
        description: "Stop: changes nothing, and shows an error.",
        field: {
          kind: "choice",
          names: { stop: "Stop", first: "First", all: "All" },
          ...onlyFor("update"),
        },
      }),
    ),
};

const forDelete = {
  deleteConditions: conditionsFor("Which rows", onlyFor("delete")),
  ifSeveralToDelete: z
    .enum(["stop", "all"], "Choose what to do if several match")
    .default("stop")
    .meta(
      shown({
        title: "If several match",
        description: "Stop: changes nothing, and shows an error.",
        field: {
          kind: "choice",
          names: { stop: "Stop", all: "Delete all" },
          ...onlyFor("delete"),
        },
      }),
    ),
};

// ---------------------------------------------------------------- Formatting

const colour = (title: string) =>
  z
    .string()
    .trim()
    .regex(/^(#[0-9a-f]{6})?$/i, "Write a colour like #FCE8B2")
    .default("")
    .meta(shown({ title, field: { kind: "text", placeholder: "#FCE8B2" } }));

/** What Google Sheets itself keeps up to date, as “Conditional formatting”. */
const look = {
  background: colour("Background colour"),
  textColour: colour("Text colour"),
  bold: yesNo("Bold"),
  italic: yesNo("Italic"),
  strikethrough: yesNo("Strikethrough"),
};
const someColumns = z
  .array(column)
  .default([])
  .meta(
    shown({
      title: "Which columns",
      description: "Without any, the whole row.",
      field: { kind: "list", itemName: "column" },
    }),
  );

const { element: condition } = conditions;
const { compareTo } = condition.shape;
/** Without the hint about earlier steps, because Google cannot know their values. */
const fixedConditions = z.array(
  condition.extend({
    compareTo: compareTo.meta(
      shown({
        title: "Value",
        field: {
          ...(compareTo.meta() as Required<Shown>).field,
          placeholder: "Value",
        },
      }),
    ),
  }),
  "Add a condition",
);

const style = z.object({
  rows: z
    .enum(["every", "matching", "heading"], "Choose which rows")
    .default("every")
    .meta(
      shown({
        title: "Which rows",
        description:
          "Every row: all rows below the heading, also new ones. Rows that match: follows the sheet by itself when a value changes. Heading row: only the first row of the tab.",
        field: {
          kind: "choice",
          names: {
            every: "Every row",
            matching: "Rows that match",
            heading: "Heading row",
          },
        },
      }),
    ),
  conditions: fixedConditions.default([]).meta({
    ...shown({
      title: "Rows that match",
      field: { kind: "row-match", ...when("rows", "matching") },
    }),
    ...least,
  }),
  columns: someColumns,
  ...look,
  underline: yesNo("Underline", {
    description: "Set each time this step runs.",
  }),
  capitals: yesNo("CAPITALS", {
    description:
      "Rewrites the text in capital letters each time this step runs.",
    // Other steps know the columns by the names in the heading row.
    field: { kind: "yes-no", ...when("rows", "every", "matching") },
  }),
});
export type Style = z.infer<typeof style>;

export const TYPES = {
  number: "Number: Number",
  percent: "Number: Percent",
  currency: "Number: Currency",
  text: "Text",
  date: "Date: Date",
  "date-time": "Date: Date time",
  time: "Date: Time",
  dropdown: "Dropdown",
  checkbox: "Checkbox",
  people: "Smart chips: People",
  file: "Smart chips: File",
  finance: "Smart chips: Finance",
  place: "Smart chips: Place",
  rating: "Smart chips: Rating",
  none: "None",
};
export type TypeName = keyof typeof TYPES;

const columnType = z.object({
  columns: z
    .array(column, "Choose at least one column")
    .min(1, "Choose at least one column")
    .meta(
      shown({ title: "Columns", field: { kind: "list", itemName: "column" } }),
    ),
  type: z
    .enum(Object.keys(TYPES) as TypeName[], "Choose a type")
    .default("number")
    .meta(
      shown({
        title: "Type",
        description:
          "As “Edit column type” in Google Sheets. Smart chips are only for a table: in Google Sheets, choose Format, then Convert to table.",
        field: { kind: "choice", names: TYPES },
      }),
    ),
  numbersAs: z
    .enum(["whole", "decimal", "unit"], "Choose how the numbers look")
    .default("whole")
    .meta(
      shown({
        title: "Show as",
        field: {
          kind: "choice",
          names: {
            whole: "Whole number",
            decimal: "Decimal number",
            unit: "Number with a unit",
          },
          ...when("type", "number"),
        },
      }),
    ),
  unit: z
    .string("Enter a unit")
    .trim()
    .max(20, "Write at most 20 characters")
    .regex(/^[^"\\]*$/, "A unit cannot have a quotation mark or a backslash")
    .default("")
    .meta(
      shown({
        title: "Unit",
        field: {
          kind: "text",
          placeholder: "km",
          ...when("numbersAs", "unit"),
        },
      }),
    ),
  amountsAs: z
    .enum(["rupees", "rupees-paise", "dollars"], "Choose how the amounts look")
    .default("rupees")
    .meta(
      shown({
        title: "Show as",
        field: {
          kind: "choice",
          names: {
            rupees: "Rupees",
            "rupees-paise": "Rupees and paise",
            dollars: "Dollars",
          },
          ...when("type", "currency"),
        },
      }),
    ),
  options: z
    .array(
      z
        .string("Write an option")
        .trim()
        .min(1, "Write an option")
        .meta(shown({ title: "Option", field: { kind: "text" } })),
    )
    .default([])
    .meta(
      shown({
        title: "Options",
        field: {
          kind: "list",
          itemName: "option",
          ...when("type", "dropdown"),
        },
      }),
    ),
});
export type ColumnType = z.infer<typeof columnType>;

const customRule = z.object({
  formula: z
    .string()
    .trim()
    .default("")
    .meta(
      shown({
        title: "Formula",
        field: {
          kind: "long-text",
          placeholder: `Colour a row when this formula is true, for example:
=AND([TOTAL AMOUNT] > 0, [PAID AMOUNT] = 0)

Write column names in [ ]. Or paste a formula from
Google Sheets, written for row 2: =$F2 > 0`,
        },
      }),
    ),
  columns: someColumns,
  ...look,
});
export type CustomRule = z.infer<typeof customRule>;

const forFormat = {
  styles: z
    .array(style)
    .default([])
    .meta(
      shown({
        title: "Style rows",
        description: "When two styles fit the same row, the upper one wins.",
        field: { kind: "list", itemName: "style", ...onlyFor("format") },
      }),
    ),
  columnTypes: z
    .array(columnType)
    .default([])
    .meta(
      shown({
        title: "Edit column type",
        field: { kind: "list", itemName: "column type", ...onlyFor("format") },
      }),
    ),
  customRules: z
    .array(customRule)
    .default([])
    .meta(
      shown({
        title: "Custom rules",
        field: { kind: "list", itemName: "custom rule", ...onlyFor("format") },
      }),
    ),
};

// ----------------------------------------------------------------- Together

type Problems = Pick<z.core.$RefinementCtx, "addIssue">;
type Path = Named["path"];
const reporter =
  (problems: Problems, at: Path = []) =>
  (path: Path, message: string) =>
    problems.addIssue({ code: "custom", path: [...at, ...path], message });

export const plain = (name: string) => name.trim().toLowerCase();

/**
 * The settings of all actions. The panel shows and saves only those of the chosen
 * one, so each is checked only there.
 */
export const input = z
  .object({
    action: z
      .enum(Object.keys(ACTIONS) as ActionName[], "Choose an action")
      .meta(
        shown({
          title: "Action",
          field: { kind: "choice", names: ACTIONS },
        }),
      ),
    ...tabSettings,
    ...forFind,
    ...forUpdate,
    ...forDelete,
    ...forAdd,
    ...forFormat,
  })
  .superRefine((settings, problems) => {
    const named = CHECKS[settings.action](settings, problems);
    reportMissing(settings.seen as SeenTab | undefined, named, problems);
  })
  .describe(
    "Works with one tab of a spreadsheet. The first row of the tab must name the columns, beginning in column A.",
  );
export type Settings = z.infer<typeof input>;

/** Report what is wrong with an action, and return the columns that it names. */
const CHECKS: Record<
  ActionName,
  (settings: Settings, problems: Problems) => Named[]
> = {
  add({ position, groupConditions, values, serialNumbers }, problems) {
    const report = reporter(problems);
    const isInGroup = position === "under-group";
    if (isInGroup && groupConditions.length === 0) {
      report(["groupConditions"], "Add a condition that says which group");
    }
    needValues(values, report);
    const numbered = new Set<string>();
    for (const [index, { column }] of serialNumbers.entries()) {
      const path = ["serialNumbers", index, "column"];
      if (numbered.has(plain(column))) {
        report(path, `“${column}” has a serial number already`);
      }
      numbered.add(plain(column));
      const isWritten = Object.entries(values).some(
        ([name, value]) => value !== "" && plain(name) === plain(column),
      );
      if (!isWritten) continue;
      report(
        path,
        `“${column}” gets a serial number, so it cannot have another value`,
      );
    }
    return [
      ...(isInGroup ? inConditions(groupConditions, "groupConditions") : []),
      ...serialNumbers.map(({ column }, index) => ({
        name: column,
        path: ["serialNumbers", index, "column"],
      })),
      ...inValues(values),
    ];
  },

  find({ rows, findConditions, take, highestIn }, problems) {
    if (rows === "every") return [];
    const report = reporter(problems);
    if (findConditions.length === 0) {
      report(["findConditions"], "Add a condition, or choose “Every row”");
    }
    const named = inConditions(findConditions, "findConditions");
    if (take !== "highest") return named;
    if (highestIn === "") {
      report(["highestIn"], "Choose the column with the numbers");
    }
    return [...named, { name: highestIn, path: ["highestIn"] }];
  },

  update({ updateConditions, values }, problems) {
    const report = reporter(problems);
    if (updateConditions.length === 0) {
      report(["updateConditions"], "Add a condition that says which row");
    }
    needValues(values, report);
    // This step may be sent twice. The second time, such a row would no longer
    // match, and the step would find none or take another one.
    const written = new Set(Object.keys(values).map(plain));
    for (const [index, { column }] of updateConditions.entries()) {
      if (!written.has(plain(column))) continue;
      report(
        ["updateConditions", index, "column"],
        `This step changes “${column}”, so it cannot find the row by it. Use a column that stays as it is, such as a phone number`,
      );
    }
    return [
      ...inConditions(updateConditions, "updateConditions"),
      ...inValues(values),
    ];
  },

  delete({ deleteConditions }, problems) {
    if (deleteConditions.length === 0) {
      reporter(problems)(
        ["deleteConditions"],
        "Add a condition that says which rows",
      );
    }
    return inConditions(deleteConditions, "deleteConditions");
  },

  format({ styles, columnTypes, customRules }, problems) {
    return [
      ...styles.flatMap((one, index) =>
        namedInStyle(one, ["styles", index], problems),
      ),
      ...namedInTypes(columnTypes, problems),
      ...customRules.flatMap((one, index) =>
        namedInRule(one, ["customRules", index], problems),
      ),
    ];
  },
};

function needValues(
  values: Settings["values"],
  report: ReturnType<typeof reporter>,
): void {
  if (Object.keys(values).some((name) => name.trim() !== "")) return;
  report(["values"], "Add at least one column");
}

const inColumns = (columns: string[], at: Path): Named[] =>
  columns.map((name, n) => ({ name, path: [...at, "columns", n] }));

export const hasLook = (one: Pick<Style, keyof typeof look>): boolean =>
  Boolean(
    one.background ||
      one.textColour ||
      one.bold ||
      one.italic ||
      one.strikethrough,
  );

function namedInStyle(style: Style, at: Path, problems: Problems): Named[] {
  const report = reporter(problems, at);
  const { rows, conditions, columns, underline } = style;
  const capitals = style.capitals && rows !== "heading";
  if (!hasLook(style) && !underline && !capitals) {
    report(["background"], "Choose a colour, or how the text looks");
  }
  if (rows !== "matching") return inColumns(columns, at);
  if (conditions.length === 0) {
    report(["conditions"], "Add a condition, or choose “Every row”");
  }
  for (const [n, condition] of conditions.entries()) {
    const problem = problemOf(condition);
    if (problem) report(["conditions", n, "compareTo"], problem);
  }
  return [
    ...inColumns(columns, at),
    ...inConditions(conditions, "conditions").map(({ name, path }) => ({
      name,
      path: [...at, ...path],
    })),
  ];
}

function namedInTypes(types: ColumnType[], problems: Problems): Named[] {
  const typed = new Set<string>();
  return types.flatMap(({ columns, type, numbersAs, unit, options }, index) => {
    const at = ["columnTypes", index];
    const report = reporter(problems, at);
    if (type === "number" && numbersAs === "unit" && unit === "") {
      report(["unit"], "Enter a unit");
    }
    if (type === "dropdown" && options.length === 0) {
      report(["options"], "Add at least one option");
    }
    for (const [n, name] of columns.entries()) {
      if (typed.has(plain(name))) {
        report(["columns", n], `“${name}” has a type already`);
      }
      typed.add(plain(name));
    }
    return inColumns(columns, at);
  });
}

function namedInRule(rule: CustomRule, at: Path, problems: Problems): Named[] {
  const report = reporter(problems, at);
  if (rule.formula.replace(/^=/, "").trim() === "") {
    report(["formula"], "Write a formula");
  }
  if (!hasLook(rule)) {
    report(["background"], "Choose a colour, or how the text looks");
  }
  return [
    ...inColumns(rule.columns, at),
    ...columnsInFormula(rule.formula).map((name) => ({
      name,
      path: [...at, "formula"],
    })),
  ];
}

// ------------------------------------------------------------------- Output

export const RESULTS = [
  "added",
  "found",
  "updated",
  "deleted",
  "not found",
  "formatted",
  "already formatted",
] as const;

export const output = z.object({
  ...rowFields,
  /** Null when there is no row. */
  rowNumber: z
    .number()
    .nullable()
    .meta(shown({ title: "Row number" })),
  result: z.enum(RESULTS).meta(shown({ title: "What happened" })),
});
export type Output = z.infer<typeof output>;
export type Item = InputItem<Settings, Output>;
/** What each action runs on. */
export type Args = RunArgs<Settings, Output, typeof connection>;

/** For an action that has no row to give. */
export const noRow = { rowNumber: null, row: {} };
export const NOT_FOUND = { ...noRow, result: "not found" as const };
