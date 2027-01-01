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
        title: "First number",
        description:
          "Each row gets one more than the highest number in the column, and never less than this. 0001 gives 0002.",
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
        title: "Number the row",
        description: "One more than the highest number in this column.",
        field: { kind: "list", itemName: "column", ...onlyFor("add") },
      }),
    ),
  position: z
    .enum(["bottom", "top", "under-group"], "Choose where the row goes")
    .default("bottom")
    .meta(
      shown({
        title: "Position",
        description:
          "Bottom: below the last row of the tab. Top: directly below the heading row. Under group: below the rows that match.",
        field: {
          kind: "choice",
          names: { bottom: "Bottom", top: "Top", "under-group": "Under group" },
          ...onlyFor("add"),
        },
      }),
    ),
  groupConditions: conditionsFor("Group", when("position", "under-group")),
  insertAfter: z
    .enum(["last", "every"], "Choose where the row goes")
    .default("last")
    .meta(
      shown({
        title: "Insert row",
        description:
          "If no row matches, it goes to the bottom. After every match: one new row below each row that matches.",
        field: {
          kind: "choice",
          names: { last: "After the last match", every: "After every match" },
          ...when("position", "under-group"),
        },
      }),
    ),
  ifThere: z
    .enum(["add", "skip", "update", "stop"], "Choose what to do")
    .default("add")
    .meta(
      shown({
        title: "Duplicates",
        description:
          "What to do if a row of the tab already has the same value in one column, such as the same phone number.",
        field: {
          kind: "choice",
          names: {
            add: "Always add",
            skip: "Skip duplicate",
            update: "Update existing",
            stop: "Stop on duplicate",
          },
          ...onlyFor("add"),
        },
      }),
    ),
  matchBy: z
    .string("Choose the column to compare")
    .trim()
    .default("")
    .meta(
      shown({
        title: "Match by",
        description:
          "Only the values in this column are compared. If the new one is empty, the row is added.",
        field: {
          kind: "sheet-column",
          ...when("ifThere", "skip", "update", "stop"),
        },
      }),
    ),
  newColumns: z
    .array(
      z
        .string("Write the name of the column")
        .trim()
        .min(1, "Write the name of the column")
        .meta(shown({ title: "Name", field: { kind: "text" } })),
    )
    .max(100, "A step can create at most 100 columns")
    .default([])
    .meta(
      shown({
        title: "New columns",
        description:
          "If the tab does not have them, the step adds them at the end of the heading row.",
        field: { kind: "list", itemName: "new column", ...onlyFor("add") },
      }),
    ),
};

// ------------------------------------------- Finding, changing and deleting

const forFind = {
  findConditions: conditions.default([]).meta(
    shown({
      title: "Match all conditions",
      description: "Without a condition, it finds every row.",
      field: { kind: "row-match", ...onlyFor("find") },
    }),
  ),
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
          ...onlyFor("find"),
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
          helpWhen: undefined,
        },
      }),
    ),
  }),
  "Add a condition",
);

/** Marks that a rule of Google's cannot make, so each run of the step sets them. */
const marks = (showWhen?: (...rows: string[]) => { showWhen: ShowWhen }) => ({
  underline: yesNo("Underline", {
    description: "Set each time this step runs.",
    field: {
      kind: "yes-no",
      ...showWhen?.("every", "matching", "heading"),
    },
  }),
  capitals: yesNo("CAPITALS", {
    description:
      "Rewrites the text in capital letters each time this step runs.",
    // Other steps know the columns by the names in the heading row.
    field: { kind: "yes-no", ...showWhen?.("every", "matching") },
  }),
});

const rowFormat = z.object({
  rows: z
    .enum(["every", "matching", "heading", "formula"], "Choose which rows")
    .default("every")
    .meta(
      shown({
        title: "Which rows",
        description:
          "Every row: all rows below the heading row, also new ones. Rows that match: follows the sheet by itself when a value changes. Heading row: only the row with the column names. Custom formula: a formula of Google Sheets.",
        field: {
          kind: "choice",
          names: {
            every: "Every row",
            matching: "Rows that match",
            heading: "Heading row",
            formula: "Custom formula",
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
  formula: z
    .string()
    .trim()
    .default("")
    .meta(
      shown({
        title: "Formula",
        field: {
          kind: "long-text",
          placeholder: `Format a row when this formula is true, for example:
=AND([TOTAL AMOUNT] > 0, [PAID AMOUNT] = 0)

Write column names in [ ]. Or paste a formula from Google
Sheets, written for the first row below the heading row:
=$F2 > 0`,
          ...when("rows", "formula"),
        },
      }),
    ),
  columns: someColumns,
  ...look,
  ...marks((...rows) => when("rows", ...rows)),
});
export type RowFormat = z.infer<typeof rowFormat>;

export const TYPES = {
  keep: "Not changed",
  number: "Number",
  percent: "Percent",
  currency: "Currency",
  unit: "Unit",
  text: "Text",
  date: "Date",
  "date-time": "Date and time",
  time: "Time",
  dropdown: "Dropdown",
  checkbox: "Checkbox",
  people: "Smart chip: People",
  file: "Smart chip: File",
  finance: "Smart chip: Finance",
  place: "Smart chip: Place",
  rating: "Smart chip: Rating",
  none: "None",
};
export type TypeName = keyof typeof TYPES;

/** Such a text stands inside quotation marks in a format of Google's. */
const inFormat = (most: number, what: string) =>
  z
    .string(`Enter ${what}`)
    .trim()
    .max(most, `Write at most ${most} characters`)
    .regex(/^[^"\\]*$/, "It cannot have a quotation mark or a backslash")
    .default("");

const columnFormat = z.object({
  column,
  type: z
    .enum(Object.keys(TYPES) as TypeName[], "Choose a type")
    .default("keep")
    .meta(
      shown({
        title: "Type",
        description:
          "What the column stores, as “Edit column type” in Google Sheets. Smart chips are only for a table: in Google Sheets, choose Format, then Convert to table. None: takes the type away again.",
        field: { kind: "choice", names: TYPES },
      }),
    ),
  numbersAs: z
    .enum(["whole", "decimal"], "Choose how the numbers look")
    .default("whole")
    .meta(
      shown({
        title: "Show as",
        field: {
          kind: "choice",
          names: { whole: "Whole number", decimal: "Decimal number" },
          ...when("type", "number", "unit"),
        },
      }),
    ),
  unit: inFormat(20, "a unit").meta(
    shown({
      title: "Unit",
      field: { kind: "text", placeholder: "km", ...when("type", "unit") },
    }),
  ),
  amountsAs: z
    .enum(
      ["rupees", "rupees-paise", "dollars", "other"],
      "Choose how the amounts look",
    )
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
            other: "Other currency",
          },
          ...when("type", "currency"),
        },
      }),
    ),
  symbol: inFormat(10, "a symbol").meta(
    shown({
      title: "Symbol",
      description: "It stands before the amount, such as € 1,250.00.",
      field: { kind: "text", placeholder: "€", ...when("amountsAs", "other") },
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
  ...look,
  ...marks(),
});
export type ColumnFormat = z.infer<typeof columnFormat>;

const forFormat = {
  columnFormats: z
    .array(columnFormat)
    .default([])
    .meta(
      shown({
        title: "Format columns",
        description:
          "What a column stores, and how it looks. A format of a row is stronger.",
        field: {
          kind: "list",
          itemName: "column",
          ...onlyFor("format"),
        },
      }),
    ),
  rowFormats: z
    .array(rowFormat)
    .default([])
    .meta(
      shown({
        title: "Format rows",
        description: "When two formats fit the same row, the upper one wins.",
        field: { kind: "list", itemName: "row", ...onlyFor("format") },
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
    "Works with one tab of a spreadsheet. One row of the tab must name the columns, beginning in column A.",
  );
export type Settings = z.infer<typeof input>;

/** Report what is wrong with an action, and return the columns that it names. */
const CHECKS: Record<
  ActionName,
  (settings: Settings, problems: Problems) => Named[]
> = {
  add(settings, problems) {
    const report = reporter(problems);
    const { position, groupConditions, values, serialNumbers } = settings;
    const { ifThere, matchBy, newColumns } = settings;
    const isInGroup = position === "under-group";
    if (isInGroup && groupConditions.length === 0) {
      report(["groupConditions"], "Add a condition that says which group");
    }
    needValues(values, report);
    const compares = ifThere !== "add";
    if (compares && matchBy === "") {
      report(["matchBy"], "Choose the column to compare");
    } else if (
      compares &&
      // Its value may be empty. That is checked for each item, and then it is added.
      !Object.keys(values).some((name) => plain(name) === plain(matchBy))
    ) {
      report(
        ["matchBy"],
        `This step writes nothing into “${matchBy}”, so there is nothing to compare. Choose a column that gets a value`,
      );
    }
    const numbered = new Set<string>();
    for (const [index, { column }] of serialNumbers.entries()) {
      const path = ["serialNumbers", index, "column"];
      if (numbered.has(plain(column))) {
        report(path, `“${column}” has a serial number already`);
      }
      numbered.add(plain(column));
      if (!writes(values, column)) continue;
      report(
        path,
        `“${column}” gets a serial number, so it cannot have another value`,
      );
    }
    const created = new Set(newColumns.map(plain));
    return [
      ...(isInGroup ? inConditions(groupConditions, "groupConditions") : []),
      ...(compares ? [{ name: matchBy, path: ["matchBy"] }] : []),
      ...serialNumbers.map(({ column }, index) => ({
        name: column,
        path: ["serialNumbers", index, "column"],
      })),
      ...inValues(values),
    ].filter(({ name }) => !created.has(plain(name)));
  },

  find({ findConditions, take, highestIn }, problems) {
    const named = inConditions(findConditions, "findConditions");
    if (take !== "highest") return named;
    if (highestIn === "") {
      reporter(problems)(["highestIn"], "Choose the column with the numbers");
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

  format({ columnFormats, rowFormats }, problems) {
    return [
      ...namedInColumns(columnFormats, problems),
      ...rowFormats.flatMap((one, index) =>
        namedInRows(one, ["rowFormats", index], problems),
      ),
    ];
  },
};

/** Whether a step writes something into a column. */
const writes = (values: Settings["values"], column: string) =>
  Object.entries(values).some(
    ([name, value]) => value.trim() !== "" && plain(name) === plain(column),
  );

function needValues(
  values: Settings["values"],
  report: ReturnType<typeof reporter>,
): void {
  if (Object.keys(values).some((name) => name.trim() !== "")) return;
  report(["values"], "Add at least one column");
}

export const hasLook = (one: Pick<RowFormat, keyof typeof look>): boolean =>
  Boolean(
    one.background ||
      one.textColour ||
      one.bold ||
      one.italic ||
      one.strikethrough,
  );

function namedInRows(format: RowFormat, at: Path, problems: Problems): Named[] {
  const report = reporter(problems, at);
  const { rows, conditions, formula, columns } = format;
  if (!hasLook(format) && !isMarked(format)) {
    report(["background"], "Choose a colour, or how the text looks");
  }
  const named: Named[] = columns.map((name, n) => ({
    name,
    path: ["columns", n],
  }));
  if (rows === "matching") {
    if (conditions.length === 0) {
      report(["conditions"], "Add a condition, or choose “Every row”");
    }
    for (const [n, condition] of conditions.entries()) {
      const problem = problemOf(condition);
      if (problem) report(["conditions", n, "compareTo"], problem);
    }
    named.push(...inConditions(conditions, "conditions"));
  }
  if (rows === "formula") {
    if (formula.replace(/^=/, "").trim() === "") {
      report(["formula"], "Write a formula");
    }
    for (const name of columnsInFormula(formula)) {
      named.push({ name, path: ["formula"] });
    }
  }
  return named.map(({ name, path }) => ({ name, path: [...at, ...path] }));
}

function namedInColumns(formats: ColumnFormat[], problems: Problems): Named[] {
  const known = new Set<string>();
  return formats.map((format, index) => {
    const at = ["columnFormats", index];
    const report = reporter(problems, at);
    const { column, type, unit, amountsAs, symbol, options } = format;
    if (type === "keep" && !hasLook(format) && !isMarked(format)) {
      report(["type"], "Choose a type, a colour, or how the text looks");
    }
    if (type === "unit" && unit === "") report(["unit"], "Enter a unit");
    if (type === "currency" && amountsAs === "other" && symbol === "") {
      report(["symbol"], "Enter a symbol");
    }
    if (type === "dropdown" && options.length === 0) {
      report(["options"], "Add at least one option");
    }
    if (known.has(plain(column))) {
      report(["column"], `“${column}” has a format already`);
    }
    known.add(plain(column));
    return { name: column, path: [...at, "column"] };
  });
}

/**
 * Whether it has something that Google cannot keep up to date by itself, so that
 * each run of the step sets it. Only Google can work out a formula of its own.
 */
export const isMarked = ({
  underline,
  capitals,
  rows = "every",
}: Pick<RowFormat, "underline" | "capitals"> & Partial<RowFormat>): boolean =>
  rows !== "formula" && (underline || (capitals && rows !== "heading"));

/** Whether it adds the row without looking whether it is there already. */
export const addsAlways = ({ ifThere }: Pick<Settings, "ifThere">): boolean =>
  ifThere === "add";

/** Whether the step goes another way when the row is there already. */
export const canBeThere = ({ ifThere }: { ifThere?: unknown }): boolean =>
  ifThere === "skip" || ifThere === "update";

// ------------------------------------------------------------------- Output

export const RESULTS = [
  "added",
  "already there",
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
