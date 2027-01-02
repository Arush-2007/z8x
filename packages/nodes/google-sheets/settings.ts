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
  add: "Add Row",
  find: "Find Rows",
  update: "Update Row",
  delete: "Delete Row",
  format: "Format Sheet",
  calculate: "Calculate",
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
/** One line of “Options”, which opens a card with these settings. */
const inCard = (card: string) => ({ group: "Options", card });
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
/** How the panel asks what happens with several rows. */
const SEVERAL = { title: "If several rows match", look: { inline: true } };

// In the order of the panel. “Options” begins with where a new row goes.
const { headingRow, ...place } = tabSettings;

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
        field: { kind: "first-number", placeholder: "1" },
      }),
    ),
});

const forAdd = {
  values: z
    .record(z.string(), z.string("Write a value for the column"))
    .default({})
    .meta(
      shown({
        title: "Match the columns",
        field: {
          kind: "sheet-columns",
          someOnly: {
            ...onlyFor("update").showWhen,
            title: "Columns to update",
          },
          numberedSetting: "serialNumbers",
          newSetting: "newColumns",
          ...onlyFor("add", "update"),
        },
      }),
    ),
  position: z
    .enum(["bottom", "top", "under-group"], "Choose where the row goes")
    .default("bottom")
    .meta(
      shown({
        title: "Position",
        field: {
          kind: "choice",
          names: { bottom: "Bottom", top: "Top", "under-group": "Under group" },
          helps: {
            bottom: "Below the last row of the tab.",
            top: "Directly below the heading row.",
            "under-group": "Below the rows that match your conditions.",
          },
          group: "Options",
          ...onlyFor("add"),
        },
      }),
    ),
  groupConditions: conditionsFor("Match all conditions", {
    kind: "row-match",
    warnIfWritten: {
      setting: "values",
      when: { setting: "insertAfter", values: ["every"] },
      text: "The new rows match these conditions too, so their number doubles each time this step runs. Write another value into one of these columns.",
    },
    ...inCard("Under group"),
    ...when("position", "under-group"),
  }),
  insertAfter: z
    .enum(["last", "every"], "Choose where the row goes")
    .default("last")
    .meta(
      shown({
        title: "Insert row",
        field: {
          kind: "choice",
          names: { last: "After the last match", every: "After every match" },
          helps: {
            last: "One new row, below the last row that matches.",
            every: "One new row below each row that matches.",
          },
          note: "No match? It is added at the bottom.",
          ...inCard("Under group"),
          ...when("position", "under-group"),
        },
      }),
    ),
  headingRow,
  serialNumbers: z
    .array(serialNumber)
    .default([])
    .meta(
      shown({
        title: "Number the row",
        field: {
          kind: "list",
          itemName: "column",
          inLine: true,
          ...inCard("Number the row"),
          ...onlyFor("add"),
        },
      }),
    ),
  ifThere: z
    .enum(["add", "skip", "update", "stop"], "Choose what to do")
    .default("add")
    .meta(
      shown({
        title: "If a match is found",
        description:
          "What to do if a row of the tab already has the same value in one column, such as the same phone number.",
        field: {
          kind: "choice",
          look: "radio",
          names: {
            add: "Always add",
            skip: "Skip duplicate",
            update: "Update existing",
            stop: "Stop on duplicate",
          },
          short: { skip: "Skip", update: "Update", stop: "Stop" },
          ...inCard("Duplicates"),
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
          ...inCard("Duplicates"),
          ...when("ifThere", "skip", "update", "stop"),
        },
      }),
    ),
  /**
   * The step adds those that the tab does not have at the end of the heading row.
   * “Match the columns” fills them in.
   */
  newColumns: z
    .array(
      z
        .string("Write the name of the column")
        .trim()
        .min(1, "Write the name of the column"),
    )
    .max(100, "A step can create at most 100 columns")
    .default([]),
};

// ------------------------------------------- Finding, changing and deleting

const forFind = {
  findConditions: conditions.default([]).meta(
    shown({
      title: "Match all conditions",
      field: {
        kind: "row-match",
        note: "Without a condition, it finds every row.",
        ...onlyFor("find"),
      },
    }),
  ),
  take: z
    .enum(["all", "first", "last", "highest"], "Choose which rows to take")
    .default("all")
    .meta(
      shown({
        title: SEVERAL.title,
        field: {
          kind: "choice",
          names: {
            all: "Return all rows",
            first: "Return the first row",
            last: "Return the last row",
            highest: "Return the highest number",
          },
          helps: {
            highest:
              "The row with the highest number in a column, such as the job number.",
          },
          ...SEVERAL.look,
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
        field: {
          kind: "sheet-column",
          inline: true,
          ...when("take", "highest"),
        },
      }),
    ),
};

const forUpdate = {
  updateConditions: conditionsFor("Find the row where", onlyFor("update")),
  ifSeveralToUpdate: z
    .enum(["stop", "first", "all"], "Choose what to do if several match")
    .default("stop")
    .meta(
      shown({
        title: SEVERAL.title,
        field: {
          kind: "choice",
          names: {
            stop: "Stop without updating",
            first: "Update the first row",
            all: "Update all rows",
          },
          helps: { stop: "Changes nothing, and shows an error." },
          ...SEVERAL.look,
          ...onlyFor("update"),
        },
      }),
    ),
};

const forDelete = {
  deleteConditions: conditionsFor(
    "Delete where all conditions match",
    onlyFor("delete"),
  ),
  ifSeveralToDelete: z
    .enum(["stop", "all"], "Choose what to do if several match")
    .default("stop")
    .meta(
      shown({
        title: SEVERAL.title,
        field: {
          kind: "choice",
          names: { stop: "Stop without deleting", all: "Delete all rows" },
          helps: { stop: "Changes nothing, and shows an error." },
          warning: "Matching rows are deleted when this step runs.",
          ...SEVERAL.look,
          ...onlyFor("delete"),
        },
      }),
    ),
};

// --------------------------------------------------------------- Calculating

const CALCULATIONS = {
  total: "Total",
  count: "Count",
  average: "Average",
  smallest: "Smallest",
  largest: "Largest",
};

const calculation = z.object({
  how: z
    .enum(
      Object.keys(CALCULATIONS) as (keyof typeof CALCULATIONS)[],
      "Choose what to calculate",
    )
    .default("total")
    .meta(
      shown({
        title: "Calculation",
        field: {
          kind: "choice",
          names: CALCULATIONS,
          helps: {
            total: "Adds up the numbers in the column.",
            count: "How many rows have something in the column.",
            average: "The total, divided by how many numbers there are.",
            smallest: "The lowest number in the column.",
            largest: "The highest number in the column.",
          },
        },
      }),
    ),
  column,
});
export type Calculation = z.infer<typeof calculation>;

/** What a result is called, such as “Total of Amount”. `RESULT_NAMES` says the same. */
export const resultName = ({ how, column }: Calculation) =>
  `${CALCULATIONS[how]} of ${column}`;
export const NUMBER_OF_ROWS = "Number of rows";
/** For the variable picker. */
const RESULT_NAMES = [
  "{eachOf}",
  "{calculations.how} of {calculations.column}",
  NUMBER_OF_ROWS,
];

const forCalculate = {
  onlyConditions: conditions.default([]).meta(
    shown({
      title: "Only rows where",
      description: "Without a condition, it uses every row.",
      field: { kind: "row-match", ...onlyFor("calculate") },
    }),
  ),
  calculations: z
    .array(calculation)
    .default([])
    .meta({
      ...shown({
        title: "Calculate",
        field: {
          kind: "list",
          itemName: "calculation",
          inLine: "without-titles",
          ...onlyFor("calculate"),
        },
      }),
      ...least,
    }),
  eachOf: z
    .string("Choose a column")
    .trim()
    .default("")
    .meta(
      shown({
        title: "One result for each",
        description:
          "One result for each different value in this column, such as one for each car. Rows without a value there are left out. “All rows together” gives a single result.",
        field: {
          kind: "sheet-column",
          none: "All rows together",
          inline: true,
          ...onlyFor("calculate"),
        },
      }),
    ),
};

// ---------------------------------------------------------------- Formatting

const colour = (title: string, of: "text" | "background") =>
  z
    .string()
    .trim()
    .regex(/^(#[0-9a-f]{6})?$/i, "Write a colour like #FCE8B2")
    .default("")
    .meta(
      shown({ title, field: { kind: "colour", of, placeholder: "#FCE8B2" } }),
    );
type Style = Extract<Field, { kind: "text-style" }>["style"];
const style = (title: string, style: Style, more: Partial<Shown> = {}) =>
  z
    .boolean()
    .default(false)
    .meta(shown({ title, field: { kind: "text-style", style }, ...more }));

/**
 * How cells look. Google Sheets itself keeps most of it up to date, as “Conditional
 * formatting”. It has none for `underline` and `capitals`, so each run of the step
 * sets them.
 */
const looks = (only?: (...rows: string[]) => { showWhen: ShowWhen }) => ({
  bold: style("Bold", "bold"),
  italic: style("Italic", "italic"),
  underline: style("Underline", "underline", {
    description: "Set each time this step runs.",
    field: {
      kind: "text-style",
      style: "underline",
      ...only?.("every", "matching", "heading"),
    },
  }),
  strikethrough: style("Strikethrough", "strikethrough"),
  capitals: style("CAPITALS", "capitals", {
    description:
      "Rewrites the text in capital letters each time this step runs.",
    field: {
      kind: "text-style",
      style: "capitals",
      // Other steps know the columns by the names in the heading row.
      ...only?.("every", "matching"),
    },
  }),
  textColour: colour("Text colour", "text"),
  background: colour("Background", "background"),
});
const someColumns = z
  .array(column)
  .default([])
  .meta(
    shown({
      title: "Which columns",
      field: {
        kind: "list",
        itemName: "column",
        note: "Without any, the whole row.",
      },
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

const rowFormat = z.object({
  rows: z
    .enum(["every", "matching", "heading", "formula"], "Choose which rows")
    .default("every")
    .meta(
      shown({
        title: "Which rows",
        field: {
          kind: "choice",
          names: {
            every: "Every row",
            matching: "Rows that match",
            heading: "Heading row",
            formula: "Custom formula",
          },
          helps: {
            every: "All rows below the heading row, also new ones.",
            matching: "Follows the sheet by itself when a value changes.",
            heading: "Only the row with the column names.",
            formula: "The rows for which a formula of Google Sheets is true.",
          },
          examples: {
            every: "Asha Patel",
            matching: "Asha Patel",
            heading: "Name",
            formula: "Asha Patel",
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
  ...looks((...rows) => when("rows", ...rows)),
});
export type RowFormat = z.infer<typeof rowFormat>;

export const TYPES = {
  keep: "Only a style",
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

/** What a cell of each type looks like. */
const EXAMPLES: Record<TypeName, string> = {
  keep: "Asha Patel",
  number: "{numbersAs}",
  percent: "12%",
  currency: "{amountsAs}",
  unit: "{numbersAs} {unit}",
  text: "Asha Patel",
  date: "31/12/2026",
  "date-time": "31/12/2026 09:30",
  time: "09:30",
  dropdown: "New ▾",
  checkbox: "☑",
  people: "Asha Patel",
  file: "Invoice.pdf",
  finance: "GOOGL",
  place: "Mumbai",
  rating: "★★★★☆",
  none: "Asha Patel",
};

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
        field: { kind: "choice", names: TYPES, examples: EXAMPLES },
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
          examples: { whole: "169", decimal: "169.50" },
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
          examples: {
            rupees: "₹12,500",
            "rupees-paise": "₹12,500.00",
            dollars: "$12,500.00",
            other: "{symbol} 12,500.00",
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
  ...looks(),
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
          inCards: true,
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
        field: {
          kind: "list",
          itemName: "row",
          inCards: true,
          isOrdered: true,
          ...onlyFor("format"),
        },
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
          field: {
            kind: "choice",
            names: ACTIONS,
            look: "title",
            icons: {
              add: "add",
              find: "find",
              update: "edit",
              delete: "delete",
              format: "format",
              calculate: "calculate",
            },
          },
        }),
      ),
    ...place,
    ...forFind,
    ...forUpdate,
    ...forDelete,
    ...forAdd,
    ...forFormat,
    ...forCalculate,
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

  calculate({ onlyConditions, calculations, eachOf }, problems) {
    const report = reporter(problems);
    if (calculations.length === 0) {
      report(["calculations"], "Add a calculation");
    }
    const names = new Set([plain(NUMBER_OF_ROWS)]);
    for (const [index, one] of calculations.entries()) {
      const name = resultName(one);
      if (names.has(plain(name))) {
        report(
          ["calculations", index, "column"],
          `“${name}” is calculated already`,
        );
      }
      names.add(plain(name));
    }
    if (names.has(plain(eachOf))) {
      report(
        ["eachOf"],
        `A result is called “${eachOf}” too. Give the column another name in the sheet`,
      );
    }
    return [
      ...inConditions(onlyConditions, "onlyConditions"),
      ...calculations.map(({ column }, index) => ({
        name: column,
        path: ["calculations", index, "column"],
      })),
      { name: eachOf, path: ["eachOf"] },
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

type Look = "background" | "textColour" | "bold" | "italic" | "strikethrough";
/** Whether it has something that Google keeps up to date by itself. */
export const hasLook = (one: Pick<RowFormat, Look>): boolean =>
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
  "calculated",
] as const;

/** It has no row to give, and its results say by themselves what they are. */
const notForCalculate = {
  offeredWhen: onlyFor(
    ...(Object.keys(ACTIONS) as ActionName[]).filter(
      (action) => action !== "calculate",
    ),
  ).showWhen,
};

export const output = z.object({
  /** Null when there is no row. */
  rowNumber: z
    .number()
    .nullable()
    .meta(shown({ title: "Row number", ...notForCalculate })),
  /** For Calculate, the results by their names. */
  row: rowFields.row.meta({
    ...(rowFields.row.meta() as Shown),
    namesWhile: { ...onlyFor("calculate").showWhen, names: RESULT_NAMES },
    ...notForCalculate,
  } satisfies Shown),
  result: z
    .enum(RESULTS)
    .meta(shown({ title: "What happened", ...notForCalculate })),
});
export type Output = z.infer<typeof output>;
export type Item = InputItem<Settings, Output>;
/** What each action runs on. */
export type Args = RunArgs<Settings, Output, typeof connection>;

/** For an action that has no row to give. */
export const noRow = { rowNumber: null, row: {} };
export const NOT_FOUND = { ...noRow, result: "not found" as const };
