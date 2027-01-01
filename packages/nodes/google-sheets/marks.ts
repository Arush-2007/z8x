import type { Json, ResourceChange } from "@z8x/core/contracts";
import { readDate } from "@z8x/core/dates";
import { AnswerTooLargeError, PermanentError } from "@z8x/core/node-format";
import { cellChange } from "../shared/google-sheets/places";
import { rowsThatFit } from "../shared/google-sheets/rows";
import {
  blocksIn,
  type GridRange,
  type Spreadsheet,
} from "../shared/google-sheets/spreadsheet";
import { isBlank, type Table, textOf } from "../shared/google-sheets/table";
import { asTyped } from "../shared/google-sheets/typed";
import { spansOf } from "./rules";
import { isMarked, type RowFormat, type Settings } from "./settings";

type Style = Pick<
  RowFormat,
  "rows" | "conditions" | "columns" | "underline" | "capitals"
>;

/** The formats with something that only this step sets, of rows and of columns. */
export const markedIn = ({
  rowFormats,
  columnFormats,
}: Pick<Settings, "rowFormats" | "columnFormats">): Style[] =>
  [
    ...rowFormats,
    ...columnFormats.map(({ column, underline, capitals }) => ({
      rows: "every" as const,
      conditions: [],
      columns: [column],
      underline,
      capitals,
    })),
  ].filter(isMarked);

interface Tab {
  sheetId: number;
  rowCount: number;
  table: Table;
  timeZone: string;
}

/**
 * The requests that underline cells and write them in capitals, without what is
 * there already, and the cells that will hold another text.
 */
export async function markRequests(
  marked: Style[],
  tab: Tab,
  spreadsheet: Spreadsheet,
): Promise<{ requests: Json[]; changed: ResourceChange[] }> {
  if (marked.length === 0) return { requests: [], changed: [] };
  const { sheetId, rowCount, table } = tab;
  const names = marked.some(({ columns }) => columns.length === 0)
    ? []
    : marked.flatMap(({ columns }) => columns);
  const cellAt = await readCells(
    spreadsheet,
    spansOf(names, table.columns).map(([start, end]) => ({
      sheetId,
      startRowIndex: 0,
      endRowIndex: rowCount,
      startColumnIndex: start,
      endColumnIndex: end,
    })),
  );
  const capitals = new Capitals(tab, cellAt);
  const underlines = marked.flatMap((style) => {
    const spans = spansOf(style.columns, table.columns);
    if (style.capitals && style.rows !== "heading") {
      capitals.add(rowsOf(style, tab), spans);
    }
    return style.underline ? underlinesFor(style, spans, tab, cellAt) : [];
  });
  return {
    requests: [...underlines, ...capitals.requests()],
    changed: capitals.changes(spreadsheet.id),
  };
}

/** The filled rows that a style is for, counted from 0 in the tab. */
function rowsOf(
  { rows, conditions }: Style,
  { table, timeZone }: Tab,
): number[] {
  const found =
    rows === "matching"
      ? rowsThatFit(table, conditions, timeZone)
      : [...table.rows.keys()].filter((at) => !isBlank(table.rows[at] ?? []));
  return found.map((at) => at + table.firstRow - 1);
}

// -------------------------------------------------------------------- Reading

interface GoogleCell {
  userEnteredValue?: { stringValue?: string };
  userEnteredFormat?: { textFormat?: { underline?: boolean } };
  dataValidation?: unknown;
  chipRuns?: unknown[];
}
type CellAt = (row: number, column: number) => GoogleCell;

const CELL_FIELDS =
  "sheets.data(startColumn,rowData.values(userEnteredValue.stringValue,userEnteredFormat.textFormat.underline,dataValidation.condition.type,chipRuns.startIndex))";

async function readCells(
  spreadsheet: Spreadsheet,
  ranges: GridRange[],
): Promise<CellAt> {
  const sheets = await spreadsheet
    .look<{
      data?: { startColumn?: number; rowData?: { values?: GoogleCell[] }[] }[];
    }>(CELL_FIELDS, ranges)
    .catch((error) => {
      if (!(error instanceof AnswerTooLargeError)) throw error;
      throw new PermanentError(
        "This tab holds more than a step can read, so it cannot be underlined or written in capitals. Choose fewer columns",
      );
    });
  const columns = new Map<number, { rows: GoogleCell[][]; at: number }>();
  for (const { startColumn = 0, rowData = [] } of sheets.flatMap(
    ({ data = [] }) => data,
  )) {
    const rows = rowData.map(({ values = [] }) => values);
    const width = Math.max(0, ...rows.map(({ length }) => length));
    for (let at = 0; at < width; at++) {
      columns.set(startColumn + at, { rows, at });
    }
  }
  return (row, column) => {
    const found = columns.get(column);
    return found?.rows[row]?.[found.at] ?? {};
  };
}

// ---------------------------------------------------------------- Underlining

function underlinesFor(
  style: Style,
  spans: [number, number][],
  tab: Tab,
  cellAt: CellAt,
): Json[] {
  const { sheetId, rowCount } = tab;
  const { firstRow } = tab.table;
  const blocks: [first: number, last: number][] =
    style.rows === "heading"
      ? [[firstRow - 2, firstRow - 2]]
      : style.rows === "every"
        ? // The empty rows too, for those that somebody adds later.
          [[firstRow - 1, Math.max(rowCount, firstRow) - 1]]
        : blocksIn(rowsOf(style, tab));
  const isUnderlined = (row: number, column: number) =>
    cellAt(row, column).userEnteredFormat?.textFormat?.underline === true;
  return blocks.flatMap(([first, last]) =>
    spans.flatMap(([start, end]) => {
      let isDone = true;
      for (let row = first; row <= last && isDone; row++) {
        for (let column = start; column < end && isDone; column++) {
          isDone = isUnderlined(row, column);
        }
      }
      if (isDone) return [];
      return [
        {
          repeatCell: {
            range: {
              sheetId,
              startRowIndex: first,
              endRowIndex: last + 1,
              startColumnIndex: start,
              endColumnIndex: end,
            },
            cell: { userEnteredFormat: { textFormat: { underline: true } } },
            fields: "userEnteredFormat.textFormat.underline",
          },
        },
      ];
    }),
  );
}

// ------------------------------------------------------------------- Capitals

/**
 * Collects the texts to write in capitals. Each is replaced only where exactly
 * that text still stands, so a row that somebody moves at the same moment never
 * gets the text of another one.
 */
class Capitals {
  /** By column and then by text: the rows where it is wanted. */
  readonly #wanted = new Map<number, Map<string, Set<number>>>();

  constructor(
    readonly tab: Tab,
    readonly cellAt: CellAt,
  ) {}

  add(rows: number[], spans: [number, number][]): void {
    for (const [start, end] of spans) {
      for (let column = start; column < end; column++) {
        const texts = this.#wanted.get(column) ?? new Map();
        this.#wanted.set(column, texts);
        for (const row of rows) {
          const text = this.#textAt(row, column);
          if (text === null || !canBeCapitals(text)) continue;
          texts.set(text, (texts.get(text) ?? new Set()).add(row));
        }
      }
    }
  }

  /** Null for a formula, a number, a dropdown, a smart chip and an empty cell. */
  #textAt(row: number, column: number): string | null {
    const { userEnteredValue, dataValidation, chipRuns } = this.cellAt(
      row,
      column,
    );
    const text = userEnteredValue?.stringValue;
    if (!text || dataValidation || chipRuns?.length) return null;
    // Rows can move between the two readings.
    const { rows, firstRow } = this.tab.table;
    const known = rows[row - firstRow + 1]?.[column];
    return known === text ? text : null;
  }

  requests(): Json[] {
    const { sheetId, table } = this.tab;
    return [...this.#wanted].flatMap(([column, texts]) => {
      const times = new Map<string, number>();
      for (const row of table.rows) {
        const text = textOf(row[column]);
        times.set(text, (times.get(text) ?? 0) + 1);
      }
      return [...texts].flatMap(([text, rows]) => {
        // One request is enough when every such cell of the column is wanted.
        const isEvery = rows.size > 1 && rows.size === times.get(text);
        const parts = isEvery
          ? [{ startRowIndex: table.firstRow - 1 }]
          : [...rows].map((row) => ({
              startRowIndex: row,
              endRowIndex: row + 1,
            }));
        return parts.map((part) => ({
          findReplace: {
            find: text,
            replacement: text.toUpperCase(),
            matchCase: true,
            matchEntireCell: true,
            range: {
              sheetId,
              ...part,
              startColumnIndex: column,
              endColumnIndex: column + 1,
            },
          },
        }));
      });
    });
  }

  changes(spreadsheetId: string): ResourceChange[] {
    return [...this.#wanted].flatMap(([column, texts]) =>
      [...texts].flatMap(([text, rows]) =>
        [...rows].flatMap((row) =>
          cellChange(
            spreadsheetId,
            this.tab.sheetId,
            row + 1,
            column,
            text.toUpperCase(),
          ),
        ),
      ),
    );
  }
}

/** Google reads the new text as if somebody typed it, so it must stay a text. */
function canBeCapitals(text: string): boolean {
  const capitals = text.toUpperCase();
  return (
    capitals !== text &&
    asTyped(capitals) === capitals &&
    !/^(TRUE|FALSE)$/.test(capitals.trim()) &&
    !readDate(capitals, "UTC", new Date())
  );
}
