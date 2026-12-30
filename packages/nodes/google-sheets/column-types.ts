import type { Json, JsonObject } from "@z8x/core/contracts";
import { AnswerTooLargeError, PermanentError } from "@z8x/core/node-format";
import type {
  GridRange,
  Spreadsheet,
} from "../shared/google-sheets/spreadsheet";
import { columnAt } from "../shared/google-sheets/table";
import type { Below } from "./formulas";
import { type ColumnFormat, TYPES, type TypeName } from "./settings";

/** What Google makes with “Convert to table”. It may leave out a 0. */
export interface GoogleTable {
  tableId?: string;
  range?: Partial<GridRange>;
  columnProperties?: (JsonObject & {
    columnIndex?: number;
    columnName?: string;
    columnType?: string;
  })[];
}

/** A type that the step sets. */
type SetType = Exclude<TypeName, "keep">;
type ColumnType = ColumnFormat & { type: SetType };

export interface TypedTab extends Below {
  sheetId: number;
  rowCount: number;
  tables: GoogleTable[];
}

/** The types that only the column of a table can have. */
const CHIPS = {
  people: "PEOPLE_CHIP",
  file: "FILES_CHIP",
  finance: "FINANCE_CHIP",
  place: "PLACE_CHIP",
  rating: "RATINGS_CHIP",
} satisfies Partial<Record<TypeName, string>>;

/** What Google calls the type of a table's column. */
const IN_TABLE: Record<SetType, string> = {
  // Google shows its own types for these only in its own way, such as every amount
  // in dollars. Without a type, the column shows what its cells say.
  number: "COLUMN_TYPE_UNSPECIFIED",
  currency: "COLUMN_TYPE_UNSPECIFIED",
  unit: "COLUMN_TYPE_UNSPECIFIED",
  percent: "PERCENT",
  text: "TEXT",
  date: "DATE",
  "date-time": "DATE_TIME",
  time: "TIME",
  dropdown: "DROPDOWN",
  checkbox: "BOOLEAN",
  ...CHIPS,
  none: "COLUMN_TYPE_UNSPECIFIED",
};

/** Without a pattern, Google shows it as people in the spreadsheet's country do. */
interface NumberFormat {
  type: string;
  pattern?: string;
}
interface Choice {
  type: "BOOLEAN" | "ONE_OF_LIST";
  options: string[];
}
/** What some cells should have. What is left out does not matter. */
interface WantedCells {
  range: GridRange;
  /** Null for none. */
  format?: NumberFormat | null;
  /** A dropdown or a box to tick. Null for neither, and for no other rule. */
  choice?: Choice | null;
  /** The column loses a type of the table, and nobody knows what that leaves. */
  isRetyped?: boolean;
}

/**
 * Google itself puts commas only after every three digits. So the numbers from a
 * lakh and from a crore get a format of their own, with the commas as text.
 */
const inLakhs = (before: string, after: string) =>
  [
    String.raw`[>=10000000]${before}##\,##\,##\,##0${after}`,
    String.raw`[>=100000]${before}##\,##\,##0${after}`,
    `${before}##,##0${after}`,
  ].join(";");

function formatOf({
  type,
  numbersAs,
  unit,
  amountsAs,
  symbol,
}: ColumnType): NumberFormat | null | undefined {
  switch (type) {
    case "number":
    case "unit":
      return {
        type: "NUMBER",
        pattern: inLakhs(
          "",
          `${numbersAs === "decimal" ? ".00" : ""}${type === "unit" ? `" ${unit}"` : ""}`,
        ),
      };
    case "currency":
      return {
        type: "CURRENCY",
        pattern: {
          rupees: () => inLakhs('"₹ "', ""),
          "rupees-paise": () => inLakhs('"₹ "', ".00"),
          dollars: () => '"$"#,##0.00',
          other: () => `"${symbol} "#,##0.00`,
        }[amountsAs](),
      };
    case "percent":
      return { type: "PERCENT", pattern: "0.00%" };
    case "text":
      return { type: "TEXT" };
    case "date":
      return { type: "DATE" };
    case "date-time":
      return { type: "DATE_TIME" };
    case "time":
      return { type: "TIME" };
    case "none":
      return null;
    default:
      return undefined;
  }
}

const choiceOf = ({ type, options }: ColumnType): Choice | null =>
  type === "dropdown"
    ? { type: "ONE_OF_LIST", options }
    : type === "checkbox"
      ? { type: "BOOLEAN", options: [] }
      : null;

const conditionOf = ({ type, options }: Choice) => ({
  type,
  ...(options.length > 0 && {
    values: options.map((userEnteredValue) => ({ userEnteredValue })),
  }),
});

/**
 * The requests that give columns their types, without what is there already. In a
 * table the column itself gets the type. Elsewhere a column has none, so its cells
 * get what Google's own menu gives them.
 */
export async function typeRequests(
  formats: ColumnFormat[],
  tab: TypedTab,
  spreadsheet: Spreadsheet,
): Promise<Json[]> {
  const cells: WantedCells[] = [];
  const inTables = new Map<GoogleTable, Map<number, ColumnType>>();
  for (const one of formats.filter(isTyped)) {
    const place = columnAt(tab.columns, one.column);
    const table = tab.tables.find((table) => holds(table, place, tab));
    if (!table && one.type in CHIPS) {
      throw new PermanentError(
        `“${tab.columns[place]}” cannot get the type “${TYPES[one.type]}”, because Google has it only in a table. In Google Sheets, choose Format, then Convert to table`,
      );
    }
    const { sheetId, rowCount, firstRow } = tab;
    const range = {
      sheetId,
      startRowIndex: firstRow - 1,
      endRowIndex: Math.max(rowCount, firstRow),
      startColumnIndex: place,
      endColumnIndex: place + 1,
    };
    const format = formatOf(one);
    if (!table) {
      cells.push({ range, format, choice: choiceOf(one) });
      continue;
    }
    const typed = inTables.get(table) ?? new Map<number, ColumnType>();
    inTables.set(table, typed.set(place, one));
    // Otherwise the type of the column says the rest.
    if (IN_TABLE[one.type] === IN_TABLE.none) {
      cells.push({ range, format, isRetyped: hasType(table, place) });
    }
  }
  return [
    ...[...inTables].flatMap(([table, typed]) =>
      tableRequest(table, typed, tab),
    ),
    ...(await cellRequests(cells, spreadsheet)),
  ];
}

const isTyped = (one: ColumnFormat): one is ColumnType => one.type !== "keep";

const holds = (
  { range = {} }: GoogleTable,
  column: number,
  { firstRow }: Below,
) =>
  (range.startRowIndex ?? 0) === firstRow - 2 &&
  column >= (range.startColumnIndex ?? 0) &&
  column < (range.endColumnIndex ?? Number.POSITIVE_INFINITY);

const hasType = ({ range, columnProperties }: GoogleTable, column: number) =>
  columnProperties?.some(
    ({ columnIndex = 0, columnType = IN_TABLE.none }) =>
      columnType !== IN_TABLE.none &&
      (range?.startColumnIndex ?? 0) + columnIndex === column,
  );

// ------------------------------------------------------------------ In a table

function tableRequest(
  { tableId = "", range = {}, columnProperties = [] }: GoogleTable,
  typed: Map<number, ColumnType>,
  { columns }: TypedTab,
): Json[] {
  const first = range.startColumnIndex ?? 0;
  // Google takes only the whole list, so the others go along as they are.
  const all = new Map(
    columnProperties.map((one) => [one.columnIndex ?? 0, one]),
  );
  let isSame = true;
  for (const [place, one] of typed) {
    const columnIndex = place - first;
    const now = all.get(columnIndex) ?? {
      columnIndex,
      columnName: columns[place] ?? "",
    };
    const { dataValidationRule: _, ...rest } = now;
    const choice = one.type === "dropdown" ? choiceOf(one) : null;
    const wanted = {
      ...rest,
      columnIndex,
      columnType: IN_TABLE[one.type],
      ...(choice && {
        dataValidationRule: { condition: conditionOf(choice) },
      }),
    };
    if (typeText(now) === typeText(wanted)) continue;
    isSame = false;
    all.set(columnIndex, wanted);
  }
  if (isSame) return [];
  return [
    {
      updateTable: {
        table: {
          tableId,
          columnProperties: [...all.values()],
        },
        fields: "columnProperties",
      },
    },
  ];
}

const typeText = ({ columnType, dataValidationRule }: JsonObject) =>
  JSON.stringify([
    columnType ?? IN_TABLE.none,
    optionsIn((dataValidationRule as GoogleValidation | undefined)?.condition),
  ]);

interface GoogleValidation {
  condition?: { type?: string; values?: { userEnteredValue?: string }[] };
}
const optionsIn = (condition: GoogleValidation["condition"]) =>
  (condition?.values ?? []).map(
    ({ userEnteredValue = "" }) => userEnteredValue,
  );

// ------------------------------------------------------------------- In cells

interface GoogleCell {
  userEnteredFormat?: { numberFormat?: Partial<NumberFormat> };
  dataValidation?: GoogleValidation;
}
interface GoogleCells {
  data?: { startColumn?: number; rowData?: { values?: GoogleCell[] }[] }[];
}

const CELL_FIELDS =
  "sheets.data(startColumn,rowData.values(userEnteredFormat.numberFormat,dataValidation.condition))";

async function cellRequests(
  wanted: WantedCells[],
  spreadsheet: Spreadsheet,
): Promise<Json[]> {
  if (wanted.length === 0) return [];
  const sheets = await spreadsheet
    .look<GoogleCells>(
      CELL_FIELDS,
      wanted.map(({ range }) => range),
    )
    .catch((error) => {
      // Setting them once more does no harm.
      if (error instanceof AnswerTooLargeError) return null;
      throw error;
    });
  const all = sheets?.flatMap(({ data = [] }) => data);
  return wanted.flatMap((one) => {
    const { range, format, choice, isRetyped } = one;
    // No two of them have a column in common.
    const found = all?.find(
      ({ startColumn = 0 }) => startColumn === (range.startColumnIndex ?? 0),
    );
    const rows = all && (found?.rowData ?? []).map(({ values = [] }) => values);
    const every = (isRight: (cell: GoogleCell) => boolean) =>
      rows !== undefined && everyCell(rows, range, isRight);
    const hasFormat =
      format === undefined ||
      (!isRetyped && every((cell) => hasNumberFormat(cell, format)));
    const hasChoice =
      choice === undefined ||
      (choice === null && rows === undefined) ||
      every((cell) => hasRightChoice(cell, choice));
    if (hasFormat && hasChoice) return [];
    return [
      {
        repeatCell: {
          range,
          cell: {
            ...(!hasFormat &&
              format && {
                userEnteredFormat: { numberFormat: { ...format } },
              }),
            ...(!hasChoice &&
              choice && {
                dataValidation: {
                  condition: conditionOf(choice),
                  showCustomUi: true,
                },
              }),
          },
          // Nothing else of the cells changes, such as their colours. What stands
          // here and not above is taken away.
          fields: [
            ...(hasFormat ? [] : ["userEnteredFormat.numberFormat"]),
            ...(hasChoice ? [] : ["dataValidation"]),
          ].join(),
        },
      },
    ];
  });
}

/** Google leaves out cells at the end that have nothing of what was asked for. */
function everyCell(
  rows: GoogleCell[][],
  { startRowIndex = 0, endRowIndex = 0, ...columns }: GridRange,
  isRight: (cell: GoogleCell) => boolean,
): boolean {
  const { startColumnIndex = 0, endColumnIndex = 0 } = columns;
  const width = endColumnIndex - startColumnIndex;
  const isComplete =
    rows.length >= endRowIndex - startRowIndex &&
    rows.every((cells) => cells.length >= width);
  return (isComplete || isRight({})) && rows.flat().every(isRight);
}

function hasNumberFormat(
  { userEnteredFormat: { numberFormat } = {} }: GoogleCell,
  wanted: NumberFormat | null,
): boolean {
  if (!wanted) return !numberFormat;
  return wanted.pattern === undefined
    ? numberFormat?.type === wanted.type
    : numberFormat?.pattern === wanted.pattern;
}

function hasRightChoice(
  { dataValidation: { condition } = {} }: GoogleCell,
  wanted: Choice | null,
): boolean {
  if (!wanted) {
    // A rule of another kind, such as “is an email”, belongs to a person.
    return !/^(BOOLEAN|ONE_OF_LIST|ONE_OF_RANGE)$/.test(condition?.type ?? "");
  }
  return (
    condition?.type === wanted.type &&
    JSON.stringify(optionsIn(condition)) === JSON.stringify(wanted.options)
  );
}
