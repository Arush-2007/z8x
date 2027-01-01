import type {
  HttpRequest,
  HttpResponse,
  Json,
  JsonObject,
} from "@z8x/core/contracts";
import { AnswerTooLargeError, SignInExpiredError } from "@z8x/core/node-format";

interface Tab {
  sheetId: number;
  title: string;
  /** Row by row, as text. Row 1 holds the names of the columns. */
  rows: string[][];
  /** How many rows and columns the grid has, also empty ones. */
  rowCount: number;
  columnCount: number;
  /**
   * How many rows its table has with the names, also empty ones, if somebody
   * chose “Convert to table”.
   */
  tableRows?: number;
  /** The row with its names. */
  tableHeading?: number;
  /** Such as `OBJECT` for a tab with only a chart. */
  sheetType: string;
  /** What stands under “Conditional formatting”, as Google keeps it. */
  colourRules: Json[];
  /** What was set in a cell beside its value, by row and column from 0. */
  looks: CellLook[][];
  /** What “Convert to table” made, as Google keeps it. */
  tables: Json[];
}

interface CellLook {
  numberFormat?: { type: string; pattern?: string };
  dataValidation?: JsonObject;
  underline?: boolean;
  chipRuns?: JsonObject[];
}

interface GridRange {
  sheetId?: number;
  startRowIndex?: number;
  endRowIndex?: number;
  startColumnIndex?: number;
  endColumnIndex?: number;
}

export interface Call {
  /**
   * Such as `read`, `tabs`, `table`, `append`, `insert`, `delete`, `update`,
   * `rules`, `cells` or `format`.
   */
  what: string;
  request: HttpRequest;
}

const MOST_BYTES = 5 * 1024 * 1024;

/**
 * Stands in for the Google Sheets API, as Google's documentation describes the
 * requests that our nodes make. What nobody could check without a real
 * account: the texts of refusals, and exactly where `append` finds a table.
 */
export class FakeGoogle {
  readonly calls: Call[] = [];
  /** The only access token that it takes. Any one, until a test ends a login. */
  token: string | null = null;
  /** Answers instead of Google, or takes its time. */
  intercept: (
    call: Call,
  ) => Promise<HttpResponse | undefined> | HttpResponse | undefined = () =>
    undefined;
  /** Runs once Google has done what was asked, and before it answers. */
  afterwards: (call: Call) => Promise<void> | void = () => {};
  /** What people call a spreadsheet, by its id. */
  readonly names = new Map<string, string>();
  private readonly spreadsheets = new Map<string, Tab[]>();

  constructor(spreadsheets: Record<string, Partial<Tab>[]> = {}) {
    for (const [id, tabs] of Object.entries(spreadsheets)) {
      this.put(id, ...tabs);
    }
  }

  put(id: string, ...tabs: Partial<Tab>[]) {
    this.spreadsheets.set(
      id,
      tabs.map(({ sheetId = 0, title = "Leads", rows = [], ...tab }) => ({
        sheetId,
        title,
        rows,
        rowCount: tab.rowCount ?? Math.max(1000, rows.length),
        columnCount: tab.columnCount ?? 26,
        tableRows: tab.tableRows,
        tableHeading: tab.tableHeading,
        sheetType: tab.sheetType ?? "GRID",
        colourRules: tab.colourRules ?? [],
        looks: tab.looks ?? [],
        tables: tab.tables ?? [],
      })),
    );
  }

  tab(id: string, sheetId = 0): Tab {
    const tab = this.spreadsheets
      .get(id)
      ?.find((tab) => tab.sheetId === sheetId);
    if (!tab) throw new Error(`The test has no tab ${sheetId} in ${id}`);
    return tab;
  }

  /** What was asked for since the last time. */
  taken(): string[] {
    return this.calls.splice(0).map(({ what }) => what);
  }

  readonly send = async (request: HttpRequest): Promise<HttpResponse> => {
    const [, id = "", path = ""] =
      /\/v4\/spreadsheets\/([\w-]+)(.*)$/.exec(request.url) ?? [];
    const holds = (part: unknown, text: string) =>
      JSON.stringify(part ?? "").includes(text);
    const what = path.endsWith(":append")
      ? "append"
      : ({
          "": holds(request.query, "conditionalFormats")
            ? "rules"
            : holds(request.query, "tables.range")
              ? "table"
              : "tabs",
          "/values:batchGetByDataFilter": "read",
          "/values:batchUpdateByDataFilter": "update",
          ":getByDataFilter": "cells",
          ":batchUpdate": holds(request.body, "insertDimension")
            ? "insert"
            : holds(request.body, "deleteDimension")
              ? "delete"
              : "format",
        }[path] ?? path);
    const call = { what, request };
    this.calls.push(call);
    const other = await this.intercept(call);
    if (other) return other;
    const { Authorization } = request.headers ?? {};
    if (this.token !== null && Authorization !== `Bearer ${this.token}`) {
      throw new SignInExpiredError("Google did not accept the login");
    }

    const tabs = this.spreadsheets.get(id);
    if (!tabs) return refusal(404, "Requested entity was not found.");
    // As it travels, without anything that JSON cannot hold.
    const body = structuredClone(request.body ?? {}) as Record<string, unknown>;
    if (["read", "append", "update"].includes(what)) {
      const asked = JSON.stringify([request.query, body]);
      if (!/UNFORMATTED_VALUE/.test(asked) || !/FORMATTED_STRING/.test(asked)) {
        throw new Error(
          "It must read numbers without a format, and dates as text",
        );
      }
    }
    const answer = this.answer(id, tabs, what, path, body);
    await this.afterwards(call);
    if (JSON.stringify(answer.body).length > MOST_BYTES) {
      throw new AnswerTooLargeError(
        "sheets.googleapis.com answered with more than 5 MB",
      );
    }
    return answer;
  };

  private answer(
    id: string,
    tabs: Tab[],
    what: string,
    path: string,
    body: Record<string, unknown>,
  ): HttpResponse {
    if (what === "tabs") {
      return ok({
        properties: { title: this.names.get(id) ?? "Our leads" },
        sheets: tabs.map(({ sheetId, title, sheetType, tables, ...grid }) => ({
          properties: {
            sheetId,
            title,
            sheetType,
            gridProperties: {
              rowCount: grid.rowCount,
              columnCount: grid.columnCount,
            },
          },
          ...(tables.length > 0 && { tables }),
        })),
      });
    }
    if (what === "table") {
      return ok({
        sheets: tabs.map(({ sheetId, title, tableRows, tableHeading = 1 }) => ({
          properties: { ...(sheetId !== 0 && { sheetId }), title },
          ...(tableRows && {
            tables: [
              {
                range: withoutZeros({
                  sheetId,
                  startRowIndex: tableHeading - 1,
                  endRowIndex: tableRows,
                }),
              },
            ],
          }),
        })),
      });
    }
    if (what === "rules") {
      return ok({
        sheets: tabs.map(({ sheetId, rowCount, colourRules, tables }) => ({
          properties: {
            ...(sheetId !== 0 && { sheetId }),
            gridProperties: { rowCount },
          },
          ...(colourRules.length > 0 && { conditionalFormats: colourRules }),
          ...(tables.length > 0 && { tables }),
        })),
      });
    }
    if (what === "cells") {
      const filters = body.dataFilters as { gridRange: GridRange }[];
      const data: Json[] = [];
      for (const { gridRange } of filters) {
        const { sheetId, startRowIndex = 0, endRowIndex } = gridRange;
        const { startColumnIndex = 0, endColumnIndex } = gridRange;
        const tab = tabs.find((tab) => tab.sheetId === sheetId);
        if (!tab) return refusal(400, `No grid with id: ${sheetId}`);
        const width = endColumnIndex ?? 26;
        const rowData = Array.from(
          { length: Math.max(tab.rows.length, tab.looks.length) },
          (_, row) => ({
            values: Array.from({ length: width }, (_, column) =>
              cellOf(tab, row, column),
            ).slice(startColumnIndex),
          }),
        ).slice(startRowIndex, endRowIndex);
        data.push({
          ...(startColumnIndex !== 0 && { startColumn: startColumnIndex }),
          rowData,
        });
      }
      return ok({ sheets: [{ data: data.reverse() }] });
    }
    if (what === "format") return this.format(tabs, body.requests as Json[]);
    if (what === "read") {
      const filters = body.dataFilters as { gridRange: GridRange }[];
      const valueRanges = [];
      for (const { gridRange } of filters) {
        const tab = tabs.find(({ sheetId }) => sheetId === gridRange.sheetId);
        if (!tab) {
          return refusal(400, `No grid with id: ${gridRange.sheetId}`);
        }
        if ((gridRange.startRowIndex ?? 0) >= tab.rowCount) {
          return refusal(400, "Range exceeds grid limits.");
        }
        valueRanges.push({
          valueRange: {
            range: rangeOf(tab, gridRange),
            majorDimension: "ROWS",
            ...given(read(tab, gridRange)),
          },
          dataFilters: [{ gridRange: withoutZeros(gridRange) }],
        });
      }
      // Nothing promises that they come in the order of the question.
      return ok({ valueRanges: valueRanges.reverse() });
    }
    if (what === "append") {
      const name = decodeURIComponent(path)
        .replace(/^\/values\//, "")
        .replace(/!A\d*:A:append$/, "");
      const tab = tabs.find(({ title }) => quote(title) === name);
      if (!tab) {
        return refusal(400, `Unable to parse range: ${name}!A:A`);
      }
      const values = body.values as (string | null)[][];
      // As one that was seen: below the last row of a table, also an empty one.
      const filled = tab.rows.findLastIndex((row) => row[0]) + 1;
      const at = Math.max(filled, tab.tableRows ?? 0);
      while (tab.rows.length < at) tab.rows.push([]);
      if (tab.tableRows) tab.tableRows = at + values.length;
      tab.rows.splice(
        at,
        0,
        ...values.map((row) => row.map((cell) => entered(cell ?? ""))),
      );
      tab.rowCount += values.length;
      const range = {
        startRowIndex: at,
        endRowIndex: at + values.length,
        startColumnIndex: 0,
        endColumnIndex: values[0]?.length ?? 1,
      };
      return ok({
        updates: {
          updatedRange: rangeOf(tab, range),
          updatedData: {
            range: rangeOf(tab, range),
            ...given(read(tab, range)),
          },
        },
      });
    }
    if (what === "update") {
      const data = body.data as {
        dataFilter: { gridRange: GridRange };
        values: (string | null)[][];
      }[];
      const responses = [];
      for (const { dataFilter, values } of data) {
        const { gridRange } = dataFilter;
        const { sheetId, startRowIndex = 0 } = gridRange;
        const tab = tabs.find((tab) => tab.sheetId === sheetId);
        if (!tab) return refusal(400, `No grid with id: ${sheetId}`);
        if (startRowIndex + values.length > tab.rowCount) {
          return refusal(400, "Range exceeds grid limits.");
        }
        for (const [n, cells] of values.entries()) {
          const row = tab.rows[startRowIndex + n] ?? [];
          for (const [column, cell] of cells.entries()) {
            if (cell !== null) row[column] = entered(cell);
          }
          tab.rows[startRowIndex + n] = Array.from(row, (cell) => cell ?? "");
        }
        // Google does not say whether a later part shows in the answer to an
        // earlier one, so nothing may depend on that.
        responses.push({
          updatedRange: rangeOf(tab, gridRange),
          dataFilter: { gridRange: withoutZeros(gridRange) },
          updatedData: given(read(tab, gridRange)),
        });
      }
      return ok({ responses });
    }
    if (what === "insert") {
      const requests = body.requests as {
        appendDimension?: { sheetId: number; length: number };
        insertDimension?: {
          range: { sheetId: number; startIndex: number; endIndex: number };
        };
      }[];
      for (const { appendDimension, insertDimension } of requests) {
        const { sheetId } = appendDimension ?? insertDimension?.range ?? {};
        const tab = tabs.find((tab) => tab.sheetId === sheetId);
        if (!tab) return refusal(400, `No grid with id: ${sheetId}`);
        if (appendDimension) tab.rowCount += appendDimension.length;
        if (!insertDimension) continue;
        const { startIndex, endIndex } = insertDimension.range;
        if (startIndex >= tab.rowCount) {
          return refusal(400, "range.startIndex must be less than the grid");
        }
        const count = endIndex - startIndex;
        const empty = Array.from({ length: count }, (): string[] => []);
        // Below the last row that is filled, it changes nothing that shows.
        if (startIndex < tab.rows.length) {
          tab.rows.splice(startIndex, 0, ...empty);
        }
        if (tab.tableRows && startIndex < tab.tableRows) tab.tableRows += count;
        tab.rowCount += count;
      }
      return ok({ replies: requests.map(() => ({})) });
    }
    if (what === "delete") {
      const requests = body.requests as {
        appendDimension?: { sheetId: number; length: number };
        deleteDimension?: {
          range: { sheetId: number; startIndex: number; endIndex: number };
        };
      }[];
      for (const { appendDimension, deleteDimension } of requests) {
        const { sheetId } = appendDimension ?? deleteDimension?.range ?? {};
        const tab = tabs.find((tab) => tab.sheetId === sheetId);
        if (!tab) return refusal(400, `No grid with id: ${sheetId}`);
        if (appendDimension) tab.rowCount += appendDimension.length;
        if (!deleteDimension) continue;
        const { startIndex, endIndex } = deleteDimension.range;
        const count = endIndex - startIndex;
        if (tab.rowCount - count < 2) {
          return refusal(400, "It is not possible to delete all rows");
        }
        tab.rows.splice(startIndex, count);
        tab.rowCount -= count;
        if (tab.tableRows && startIndex < tab.tableRows) tab.tableRows -= count;
      }
      return ok({ replies: requests.map(() => ({})) });
    }
    throw new Error(`The stand-in for Google does not know ${path}`);
  }

  /** All or nothing, so the work is done on copies. */
  private format(tabs: Tab[], requests: Json[]): HttpResponse {
    const copies = new Map(tabs.map((tab) => [tab.sheetId, copyOf(tab)]));
    const replies: Json[] = [];
    for (const [at, request] of requests.entries()) {
      const [[kind, asked] = ["", {}]] = Object.entries(request as JsonObject);
      const change = CHANGES[kind];
      if (!change) throw new Error(`The stand-in does not know ${kind}`);
      const { refused, reply = {} } = change(copies, asked as never);
      if (refused) return refusal(400, `Invalid requests[${at}].${refused}`);
      replies.push(reply);
    }
    for (const tab of tabs) Object.assign(tab, copies.get(tab.sheetId));
    return ok({ replies });
  }
}

const copyOf = (tab: Tab): Tab => ({
  ...tab,
  rows: structuredClone(tab.rows),
  looks: structuredClone(tab.looks),
  tables: structuredClone(tab.tables),
  colourRules: [...tab.colourRules],
});

/** A cell as Google describes it, with only the fields that our steps ask for. */
function cellOf(tab: Tab, row: number, column: number): JsonObject {
  const text = tab.rows[row]?.[column] ?? "";
  const { numberFormat, dataValidation, underline, chipRuns } =
    tab.looks[row]?.[column] ?? {};
  const isText = typeof given([[text]]).values?.[0]?.[0] === "string";
  return {
    ...(isText &&
      text !== "#A FORMULA" && { userEnteredValue: { stringValue: text } }),
    ...((numberFormat || underline) && {
      userEnteredFormat: {
        ...(numberFormat && { numberFormat }),
        ...(underline && { textFormat: { underline } }),
      },
    }),
    ...(dataValidation && { dataValidation }),
    ...(chipRuns && { chipRuns }),
  };
}

/** Every cell of a range, by row and column. */
function* cellsIn(tab: Tab, range: GridRange): Generator<[number, number]> {
  const { startRowIndex = 0, endRowIndex = tab.rowCount } = range;
  const { startColumnIndex = 0, endColumnIndex = 26 } = range;
  for (let row = startRowIndex; row < endRowIndex; row++) {
    for (let column = startColumnIndex; column < endColumnIndex; column++) {
      yield [row, column];
    }
  }
}

type Change = (
  tabs: Map<number, Tab>,
  // Each request has a shape of its own, which its line below names.
  // biome-ignore lint/suspicious/noExplicitAny: see above
  asked: any,
) => { refused?: string; reply?: Json };

const CHANGES: Record<string, Change> = {
  appendDimension(tabs, { sheetId, dimension, length }) {
    const tab = tabs.get(sheetId);
    if (!tab) return { refused: `appendDimension: No grid ${sheetId}` };
    if (dimension === "ROWS") tab.rowCount += length;
    else tab.columnCount += length;
    return {};
  },
  updateCells(tabs, { start, rows, fields }) {
    if (fields !== "userEnteredValue") {
      throw new Error(`It would also change ${fields}`);
    }
    const tab = tabs.get(start.sheetId);
    if (!tab) return { refused: `updateCells: No grid ${start.sheetId}` };
    for (const [n, { values }] of rows.entries()) {
      const row = start.rowIndex + n;
      if (
        row >= tab.rowCount ||
        start.columnIndex + values.length > tab.columnCount
      ) {
        return { refused: "updateCells: Range exceeds grid limits" };
      }
      while (tab.rows.length <= row) tab.rows.push([]);
      const cells = tab.rows[row] ?? [];
      for (const [at, { userEnteredValue }] of values.entries()) {
        cells[start.columnIndex + at] = userEnteredValue.stringValue;
      }
      tab.rows[row] = Array.from(cells, (cell) => cell ?? "");
    }
    return {};
  },
  deleteConditionalFormatRule(tabs, { sheetId, index }) {
    const [gone] = tabs.get(sheetId)?.colourRules.splice(index, 1) ?? [];
    return gone
      ? { reply: { deleteConditionalFormatRule: { rule: gone } } }
      : { refused: `deleteConditionalFormatRule: No rule on ${index}` };
  },
  addConditionalFormatRule(tabs, { index, rule }) {
    const list = tabs.get(rule.ranges[0].sheetId)?.colourRules;
    if (!list || index > list.length) {
      return { refused: "addConditionalFormatRule: Index out of bounds" };
    }
    if (!hasAllowedFormat(rule)) {
      return {
        refused:
          "addConditionalFormatRule: ConditionalFormatRule.format only supports bold, italic, strikethrough, foreground color and background color.",
      };
    }
    list.splice(index, 0, asKept(rule));
    return {};
  },
  repeatCell(tabs, { range, cell, fields }) {
    const tab = tabs.get(range.sheetId);
    if (!tab) return { refused: `repeatCell: No grid ${range.sheetId}` };
    for (const [row, column] of cellsIn(tab, range)) {
      while (tab.looks.length <= row) tab.looks.push([]);
      const looks = tab.looks[row] ?? [];
      while (looks.length <= column) looks.push({});
      const look: CellLook = { ...looks[column] };
      for (const field of fields.split(",")) {
        // A field that is named and not given is taken away.
        if (field === "userEnteredFormat.numberFormat") {
          // As in a real sheet: there, the type of the column says how it looks.
          if (isTyped(tab, row, column)) continue;
          look.numberFormat = cell.userEnteredFormat?.numberFormat;
        } else if (field === "userEnteredFormat.textFormat.underline") {
          look.underline = cell.userEnteredFormat?.textFormat?.underline;
        } else if (field === "dataValidation") {
          look.dataValidation = cell.dataValidation;
        } else throw new Error(`It would also change ${field}`);
      }
      looks[column] = JSON.parse(JSON.stringify(look));
    }
    return {};
  },
  updateTable(tabs, { table, fields }) {
    if (!["columnProperties", "range"].includes(fields)) {
      throw new Error(`It would also change ${fields}`);
    }
    for (const { tables } of tabs.values()) {
      const at = tables.findIndex(
        (one) => (one as JsonObject).tableId === table.tableId,
      );
      if (at === -1) continue;
      for (const one of table.columnProperties ?? []) {
        const { columnType, dataValidationRule } = one;
        if ((columnType === "DROPDOWN") !== Boolean(dataValidationRule)) {
          return { refused: "updateTable: Only a dropdown has a rule" };
        }
      }
      tables[at] = asKept({ ...(tables[at] as JsonObject), ...table });
      return {};
    }
    return { refused: `updateTable: No table ${table.tableId}` };
  },
  findReplace(tabs, { find, replacement, range, ...how }) {
    if (!how.matchCase || !how.matchEntireCell || how.includeFormulas) {
      throw new Error("It would also change other cells");
    }
    const tab = tabs.get(range.sheetId);
    if (!tab) return { refused: `findReplace: No grid ${range.sheetId}` };
    for (const [row, column] of cellsIn(tab, range)) {
      const cells = tab.rows[row];
      if (cells && cells[column] === find) cells[column] = entered(replacement);
    }
    return {};
  },
};

/** Whether a table gives the cell a type of its own. */
const isTyped = ({ tables }: Tab, row: number, column: number) =>
  (tables as { range?: GridRange; columnProperties?: JsonObject[] }[]).some(
    ({ range = {}, columnProperties = [] }) =>
      row >= (range.startRowIndex ?? 0) &&
      row < (range.endRowIndex ?? 0) &&
      columnProperties.some(
        ({ columnIndex = 0, columnType = "COLUMN_TYPE_UNSPECIFIED" }) =>
          columnType !== "COLUMN_TYPE_UNSPECIFIED" &&
          column === (range.startColumnIndex ?? 0) + Number(columnIndex),
      ),
  );

/**
 * Google leaves out every 0, also in a colour, and keeps the parts of a colour
 * less exactly than JavaScript does.
 */
const asKept = (rule: Json): Json =>
  JSON.parse(
    JSON.stringify(rule, (_, value) =>
      value === 0
        ? undefined
        : typeof value === "number" && !Number.isInteger(value)
          ? Math.fround(value)
          : value,
    ),
  );

const ok = (body: Json): HttpResponse => ({ status: 200, headers: {}, body });

export const refusal = (
  status: number,
  message: string,
  reason = "",
): HttpResponse => ({
  status,
  headers: {},
  body: { error: { code: status, message, errors: [{ message, reason }] } },
});

const TEXT_FORMATS = ["bold", "italic", "strikethrough", "foregroundColor"];

/** Google also says no to a `textFormat` with nothing in it. */
function hasAllowedFormat(rule: JsonObject | undefined): boolean {
  const { format = {} } = (rule?.booleanRule ?? {}) as { format?: JsonObject };
  const { backgroundColor, textFormat, ...others } = format;
  const texts = Object.keys(textFormat ?? {});
  return (
    Object.keys(others).length === 0 &&
    (textFormat === undefined
      ? backgroundColor !== undefined
      : texts.length > 0) &&
    texts.every((name) => TEXT_FORMATS.includes(name))
  );
}

/** Some of Google's answers leave out a 0. */
const withoutZeros = (range: GridRange) =>
  Object.fromEntries(Object.entries(range).filter(([, value]) => value !== 0));

function read(tab: Tab, range: GridRange): string[][] {
  const { startRowIndex = 0, endRowIndex, startColumnIndex = 0 } = range;
  return tab.rows
    .slice(startRowIndex, endRowIndex)
    .map((row) => row.slice(startColumnIndex, range.endColumnIndex));
}

/**
 * Without the empty cells at the end of a row, and the empty rows at the end.
 * Numbers come as numbers, because our nodes ask for values without a format.
 */
function given(rows: string[][]): { values?: Json[][] } {
  const values = rows.map((row) =>
    row
      .slice(0, row.findLastIndex((cell) => cell !== "") + 1)
      .map((cell): Json => {
        if (cell === "TRUE" || cell === "FALSE") return cell === "TRUE";
        return cell !== "" && String(Number(cell)) === cell
          ? Number(cell)
          : cell;
      }),
  );
  const last = values.findLastIndex((row) => row.length > 0);
  return last === -1 ? {} : { values: values.slice(0, last + 1) };
}

/** What a cell shows after somebody typed this. */
function entered(text: string): string {
  if (text.startsWith("'")) return text.slice(1);
  if (/^[=+]/.test(text)) return "#A FORMULA";
  if (/^-?\d+(\.\d+)?$/.test(text)) return String(Number(text));
  if (/^\d{1,3}(,\d{2,3})*,\d{3}$/.test(text)) return text.replaceAll(",", "");
  return text;
}

const quote = (title: string) => `'${title.replaceAll("'", "''")}'`;
const letter = (column: number) => String.fromCharCode(65 + column);
const rangeOf = (
  { title, rowCount }: Tab,
  {
    startRowIndex = 0,
    endRowIndex,
    startColumnIndex = 0,
    endColumnIndex = 26,
  }: GridRange,
) =>
  `${quote(title)}!${letter(startColumnIndex)}${startRowIndex + 1}:${letter(endColumnIndex - 1)}${endRowIndex ?? rowCount}`;
