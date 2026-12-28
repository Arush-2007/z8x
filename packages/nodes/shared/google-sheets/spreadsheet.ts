import type { HttpResponse, Json } from "@z8x/core/contracts";
import {
  AnswerTooLargeError,
  BusyError,
  type Connection,
  NoAnswerError,
  type NodeTools,
  PermanentError,
  TemporaryError,
} from "@z8x/core/node-format";
import { quoted } from "./places";

const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const BUSY_MS = 30_000;
const MAY_BE_WRITTEN = "It may have changed the spreadsheet";

/** A part of a tab. Counted from 0, and without its end. An open side has no limit. */
export type GridRange = {
  sheetId: number;
  startRowIndex?: number;
  endRowIndex?: number;
  startColumnIndex?: number;
  endColumnIndex?: number;
};

/** What stands in a range: numbers without their format, and dates as they look. */
export interface Values {
  /** In A1 notation, with the name that the tab has now. */
  range: string;
  values: Json[][];
}

/** How a rule makes cells look. A colour is `#RRGGBB`, or empty to leave it as it is. */
export interface RuleStyle {
  background: string;
  textColour: string;
  bold: boolean;
  italic: boolean;
  strikethrough: boolean;
}

/** A rule of a tab, which people find under “Conditional formatting”. */
export interface ColourRule {
  ranges: GridRange[];
  /** Null for a rule of another kind, such as a colour scale. */
  formula: string | null;
  style: RuleStyle;
}

/** How the numbers of some cells look, such as `"₹ "##,##0`. */
export interface NumberFormat {
  range: GridRange;
  pattern: string;
}

/** Google understood the request, and said no. Nothing was changed. */
export class GoogleRefusal extends PermanentError {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * How values are read, everywhere. A check compares what it reads with what a step
 * said it wrote, so both must see the same text.
 *
 * A number comes without its format: `₹ 1,69,614` is 169614, so that it can be
 * compared and calculated with. Plain, a date would be a number of days, so it
 * comes as the spreadsheet shows it.
 */
const NUMBERS = "UNFORMATTED_VALUE";
const DATES = "FORMATTED_STRING";

/**
 * One spreadsheet at Google, reached with one account. Every method is one
 * request, and works with `drive.file`: only for files that the person has chosen.
 */
export class Spreadsheet {
  constructor(
    readonly id: string,
    private readonly http: NodeTools["http"],
    private readonly connection: Connection,
  ) {}

  /**
   * Reads parts of tabs. The answers are in the order that was asked for. One is
   * undefined when Google left it out. Google refuses the whole request when one
   * of the tabs does not exist.
   */
  async read(ranges: GridRange[]): Promise<(Values | undefined)[]> {
    const { valueRanges = [] } = (await this.readWith(
      "/values:batchGetByDataFilter",
      {
        dataFilters: ranges.map((gridRange) => ({ gridRange })),
        valueRenderOption: NUMBERS,
        dateTimeRenderOption: DATES,
      },
    )) as { valueRanges?: Answered[] };
    return ranges.map((range) => {
      const found = valueRanges.find(({ dataFilters = [] }) =>
        dataFilters.some(({ gridRange }) => isSame(gridRange, range)),
      )?.valueRange;
      return found && { range: found.range ?? "", values: found.values ?? [] };
    });
  }

  /** Its name and its tabs, without those that hold only a chart. */
  async about(): Promise<{
    name: string;
    tabs: { id: string; name: string }[];
  }> {
    const { properties, sheets = [] } = (await this.send({
      method: "GET",
      path: "",
      query: {
        fields: "properties.title,sheets.properties(sheetId,title,sheetType)",
      },
    })) as {
      properties?: { title?: string };
      sheets?: {
        properties?: { sheetId?: number; title?: string; sheetType?: string };
      }[];
    };
    return {
      name: properties?.title ?? "",
      tabs: sheets.flatMap(({ properties: tab = {} }) =>
        (tab.sheetType ?? "GRID") === "GRID"
          ? [{ id: String(tab.sheetId ?? 0), name: tab.title ?? "" }]
          : [],
      ),
    };
  }

  /** Every tab, with the number of rows it has, also empty ones. */
  async tabs(): Promise<Map<number, { title: string; rowCount: number }>> {
    const answer = await this.send({
      method: "GET",
      path: "",
      query: {
        fields: "sheets.properties(sheetId,title,gridProperties.rowCount)",
      },
    });
    const { sheets = [] } = answer as {
      sheets?: {
        properties?: {
          sheetId?: number;
          title?: string;
          gridProperties?: { rowCount?: number };
        };
      }[];
    };
    return new Map(
      sheets.map(({ properties = {} }) => [
        properties.sheetId ?? 0,
        {
          title: properties.title ?? "",
          rowCount: properties.gridProperties?.rowCount ?? 0,
        },
      ]),
    );
  }

  /**
   * What a tab is called now, and how many rows its table has with the names, also
   * empty ones. A table is what Google makes with “Convert to table”. Without one
   * that begins in A1, that is null. The answer is null when there is no such tab.
   */
  async tableOf(
    sheetId: number,
  ): Promise<{ title: string; tableRows: number | null } | null> {
    const { sheets = [] } = (await this.send({
      method: "GET",
      path: "",
      query: { fields: "sheets(properties(sheetId,title),tables.range)" },
    })) as {
      sheets?: {
        properties?: { sheetId?: number; title?: string };
        tables?: { range?: Partial<GridRange> }[];
      }[];
    };
    const tab = sheets.find(
      ({ properties }) => (properties?.sheetId ?? 0) === sheetId,
    );
    if (!tab) return null;
    const table = (tab.tables ?? []).find(
      ({ range = {} }) => !range.startRowIndex && !range.startColumnIndex,
    );
    return {
      title: tab.properties?.title ?? "",
      tableRows: table?.range?.endRowIndex ?? null,
    };
  }

  /**
   * Adds rows below the last one that is filled in the first column, and returns
   * what Google made of them. It inserts them, so nothing below is overwritten,
   * and two workflows that add at the same moment do not write over each other.
   *
   * In a table that was made with “Convert to table”, they go below its last row,
   * also when that one is empty.
   */
  async append(title: string, rows: (string | null)[][]): Promise<Values> {
    const { updates } = (await this.send({
      method: "POST",
      path: `/values/${encodeURIComponent(`${quoted(title)}!A:A`)}:append`,
      query: {
        valueInputOption: "USER_ENTERED",
        insertDataOption: "INSERT_ROWS",
        includeValuesInResponse: "true",
        responseValueRenderOption: NUMBERS,
        responseDateTimeRenderOption: DATES,
      },
      body: { majorDimension: "ROWS", values: rows },
    })) as { updates?: { updatedRange?: string; updatedData?: Written } };
    return {
      range: updates?.updatedRange ?? "",
      values: updates?.updatedData?.values ?? [],
    };
  }

  /** Writes over ranges. A null leaves its cell as it is. */
  async write(
    parts: { range: GridRange; values: (string | null)[][] }[],
  ): Promise<(Values | undefined)[]> {
    const { responses = [] } = (await this.send({
      method: "POST",
      path: "/values:batchUpdateByDataFilter",
      body: {
        valueInputOption: "USER_ENTERED",
        data: parts.map(({ range, values }) => ({
          dataFilter: { gridRange: range },
          majorDimension: "ROWS",
          values,
        })),
        includeValuesInResponse: true,
        responseValueRenderOption: NUMBERS,
        responseDateTimeRenderOption: DATES,
      },
    })) as {
      responses?: {
        updatedRange?: string;
        updatedData?: Written;
        dataFilter?: Filter;
      }[];
    };
    return parts.map(({ range }) => {
      const found = responses.find(({ dataFilter }) =>
        isSame(dataFilter?.gridRange, range),
      );
      return (
        found && {
          range: found.updatedRange ?? "",
          values: found.updatedData?.values ?? [],
        }
      );
    });
  }

  /**
   * Puts in empty rows. Each `rowIndex` is counted from 0, and says where the row
   * stands once all of them are there.
   */
  async insertRows(
    sheetId: number,
    rows: { rowIndex: number; looksLikeAbove: boolean }[],
  ): Promise<void> {
    await this.send({
      method: "POST",
      path: ":batchUpdate",
      body: {
        requests: [
          // Google puts a row only above one that exists. The last row that is
          // filled may be the last one of the tab.
          { appendDimension: { sheetId, dimension: "ROWS", length: 1 } },
          // From the top, so that each one finds the others above it in place.
          ...rows
            .toSorted((a, b) => a.rowIndex - b.rowIndex)
            .map(({ rowIndex, looksLikeAbove }) => ({
              insertDimension: {
                range: {
                  sheetId,
                  dimension: "ROWS",
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
                inheritFromBefore: looksLikeAbove,
              },
            })),
        ],
      },
    });
  }

  /**
   * Deletes rows for good, all or none. The rows below them move up.
   *
   * @param rows by tab. Each one is counted from 0, as it stands before
   * @param isAll whether nothing but the names is left on a tab. Google keeps no
   *   tab without a row below frozen ones, so it then gets an empty one.
   */
  async deleteRows(
    tabs: { sheetId: number; rows: number[]; isAll: boolean }[],
  ): Promise<void> {
    await this.send({
      method: "POST",
      path: ":batchUpdate",
      body: {
        requests: tabs.flatMap(({ sheetId, rows, isAll }) => [
          ...(isAll
            ? [{ appendDimension: { sheetId, dimension: "ROWS", length: 1 } }]
            : []),
          // From the bottom, so that the others keep their places.
          ...blocksIn(rows)
            .reverse()
            .map(([first, last]) => ({
              deleteDimension: {
                range: {
                  sheetId,
                  dimension: "ROWS",
                  startIndex: first,
                  endIndex: last + 1,
                },
              },
            })),
        ]),
      },
    });
  }

  /** The rules of a tab in their order, or null when there is no such tab. */
  async colourRules(
    sheetId: number,
  ): Promise<{ rowCount: number; rules: ColourRule[] } | null> {
    const { sheets = [] } = (await this.send({
      method: "GET",
      path: "",
      query: {
        fields:
          "sheets(properties(sheetId,gridProperties.rowCount),conditionalFormats)",
      },
    })) as {
      sheets?: {
        properties?: {
          sheetId?: number;
          gridProperties?: { rowCount?: number };
        };
        conditionalFormats?: GoogleRule[];
      }[];
    };
    const tab = sheets.find(
      ({ properties }) => (properties?.sheetId ?? 0) === sheetId,
    );
    return tab
      ? {
          rowCount: tab.properties?.gridProperties?.rowCount ?? 0,
          rules: (tab.conditionalFormats ?? []).map(readRule),
        }
      : null;
  }

  /**
   * The number format of each cell of some ranges, row by row, or null for a cell
   * that has none. The ranges are of one tab, and no two have a column in common.
   */
  async numberFormats(ranges: GridRange[]): Promise<(string | null)[][][]> {
    const { sheets = [] } = (await this.send({
      method: "POST",
      path: ":getByDataFilter",
      query: {
        fields:
          "sheets.data(startColumn,rowData.values.userEnteredFormat.numberFormat.pattern)",
      },
      body: { dataFilters: ranges.map((gridRange) => ({ gridRange })) },
      onlyReads: true,
    })) as { sheets?: { data?: GoogleCells[] }[] };
    const all = sheets.flatMap(({ data = [] }) => data);
    return ranges.map(({ startColumnIndex = 0 }) => {
      const found = all.find(
        ({ startColumn = 0 }) => startColumn === startColumnIndex,
      );
      return (found?.rowData ?? []).map(({ values = [] }) =>
        values.map(
          (cell) => cell.userEnteredFormat?.numberFormat?.pattern ?? null,
        ),
      );
    });
  }

  /**
   * Takes rules out of a tab, puts others in and sets number formats, all or
   * nothing. Returns the rules that Google took out: a place is all that names a
   * rule, so it is another one when somebody has moved them since they were read.
   *
   * @param remove their places in the list, from 0
   * @param at the place of the first new one, once the others are gone
   */
  async format(
    sheetId: number,
    {
      remove,
      at,
      add,
      numbers,
    }: {
      remove: number[];
      at: number;
      add: ColourRule[];
      numbers: NumberFormat[];
    },
  ): Promise<ColourRule[]> {
    const { replies = [] } = (await this.send({
      method: "POST",
      path: ":batchUpdate",
      body: {
        requests: [
          // From the last one, so that the others keep their places.
          ...remove
            .toSorted((a, b) => b - a)
            .map((index) => ({
              deleteConditionalFormatRule: { sheetId, index },
            })),
          ...add.map((rule, n) => ({
            addConditionalFormatRule: { index: at + n, rule: writeRule(rule) },
          })),
          ...numbers.map(({ range, pattern }) => ({
            repeatCell: {
              range,
              cell: {
                userEnteredFormat: {
                  numberFormat: { type: "NUMBER", pattern },
                },
              },
              // Nothing else of the cells changes, such as their colours.
              fields: "userEnteredFormat.numberFormat",
            },
          })),
        ],
      },
    })) as {
      replies?: { deleteConditionalFormatRule?: { rule?: GoogleRule } }[];
    };
    return replies.flatMap(({ deleteConditionalFormatRule: removed }) =>
      removed?.rule ? readRule(removed.rule) : [],
    );
  }

  /** Google wants a POST for some reads. */
  private readWith(path: string, body: Json) {
    return this.send({ method: "POST", path, body, onlyReads: true });
  }

  private async send({
    method,
    path,
    query,
    body,
    onlyReads = method === "GET",
  }: {
    method: "GET" | "POST";
    path: string;
    query?: Record<string, string>;
    body?: Json;
    onlyReads?: boolean;
  }): Promise<Json> {
    const answer = await this.http
      .send({
        method,
        url: `${SHEETS}/${this.id}${path}`,
        query: { ...query, prettyPrint: "false" },
        headers: {
          Authorization: `Bearer ${this.connection.secrets.access_token}`,
        },
        body,
        onlyReads,
      })
      .catch((error) => {
        // A lost read changed nothing, so there is no need to ask a person.
        if (onlyReads && error instanceof NoAnswerError) {
          throw new TemporaryError(error.message);
        }
        // Google did what it answers to, also when the answer is too long.
        if (!onlyReads && error instanceof AnswerTooLargeError) {
          throw new NoAnswerError(`${error.message}. ${MAY_BE_WRITTEN}`);
        }
        throw error;
      });
    if (answer.status >= 200 && answer.status < 300) {
      // An empty answer means that nothing is there.
      return answer.body === "" || answer.body === null ? {} : answer.body;
    }
    throw errorFor(answer, onlyReads);
  }
}

/** The first and the last of numbers that follow each other, from the lowest. */
function blocksIn(rows: number[]): [first: number, last: number][] {
  const blocks: [number, number][] = [];
  for (const row of rows.toSorted((a, b) => a - b)) {
    const block = blocks.at(-1);
    if (block && block[1] === row - 1) block[1] = row;
    else blocks.push([row, row]);
  }
  return blocks;
}

interface GoogleCells {
  startColumn?: number;
  rowData?: {
    values?: { userEnteredFormat?: { numberFormat?: { pattern?: string } } }[];
  }[];
}

/** Each part from 0 to 1. Google leaves out a 0. */
type GoogleColour = { red?: number; green?: number; blue?: number };
type GoogleRule = {
  ranges?: Partial<GridRange>[];
  booleanRule?: {
    condition?: { type?: string; values?: { userEnteredValue?: string }[] };
    format?: {
      backgroundColor?: GoogleColour;
      textFormat?: {
        foregroundColor?: GoogleColour;
        bold?: boolean;
        italic?: boolean;
        strikethrough?: boolean;
      };
    };
  };
};

function readRule({ ranges = [], booleanRule }: GoogleRule): ColourRule {
  const { condition, format = {} } = booleanRule ?? {};
  const { backgroundColor, textFormat = {} } = format;
  return {
    ranges: ranges.map((range) => ({ ...range, sheetId: range.sheetId ?? 0 })),
    formula:
      condition?.type === "CUSTOM_FORMULA"
        ? (condition.values?.[0]?.userEnteredValue ?? null)
        : null,
    style: {
      background: readColour(backgroundColor),
      textColour: readColour(textFormat.foregroundColor),
      bold: textFormat.bold ?? false,
      italic: textFormat.italic ?? false,
      strikethrough: textFormat.strikethrough ?? false,
    },
  };
}

function writeRule({ ranges, formula, style }: ColourRule): GoogleRule {
  const { background, textColour, bold, italic, strikethrough } = style;
  // A false would take away what a person has made bold.
  const textFormat = {
    ...(textColour && { foregroundColor: writeColour(textColour) }),
    ...(bold && { bold }),
    ...(italic && { italic }),
    ...(strikethrough && { strikethrough }),
  };
  return {
    ranges,
    booleanRule: {
      condition: {
        type: "CUSTOM_FORMULA",
        values: [{ userEnteredValue: formula ?? "" }],
      },
      format: {
        ...(background && { backgroundColor: writeColour(background) }),
        // Google refuses the whole request when this is there and empty.
        ...(Object.keys(textFormat).length > 0 && { textFormat }),
      },
    },
  };
}

const readColour = (colour: GoogleColour | undefined) =>
  colour
    ? `#${[colour.red, colour.green, colour.blue]
        .map((part = 0) =>
          Math.round(part * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`
    : "";

const writeColour = (colour: string): GoogleColour => {
  const part = (at: number) =>
    Number.parseInt(colour.slice(at, at + 2), 16) / 255;
  return { red: part(1), green: part(3), blue: part(5) };
};

interface Written {
  values?: Json[][];
}
interface Filter {
  gridRange?: Partial<GridRange>;
}
interface Answered {
  valueRange?: Written & { range?: string };
  dataFilters?: Filter[];
}

/** Google may leave out a 0. */
const isSame = (a: Partial<GridRange> | undefined, b: GridRange) =>
  (a?.sheetId ?? 0) === b.sheetId &&
  (a?.startRowIndex ?? 0) === (b.startRowIndex ?? 0);

/** Google repeats what went wrong in several places, depending on the API. */
const TOO_MANY =
  /rateLimitExceeded|quotaExceeded|RATE_LIMIT_EXCEEDED|RESOURCE_EXHAUSTED/i;
const SWITCHED_OFF = /SERVICE_DISABLED|accessNotConfigured/;

function errorFor({ status, body }: HttpResponse, onlyReads: boolean): Error {
  const { error } = (body ?? {}) as { error?: { message?: string } };
  const details = JSON.stringify(error ?? "");
  const said = error?.message ? `: ${error.message.slice(0, 300)}` : "";

  if (status === 403 && TOO_MANY.test(details)) {
    return new BusyError("Google asked to slow down", BUSY_MS);
  }
  if (status === 403 && SWITCHED_OFF.test(details)) {
    return new PermanentError(
      "The Google Sheets API is not switched on for this platform",
    );
  }
  if (status === 403) {
    return new GoogleRefusal(
      `Google does not let this account do this. It may lack access to the spreadsheet, or the cells are protected${said}`,
      status,
    );
  }
  if (status === 404) {
    return new GoogleRefusal(
      "Google cannot find this spreadsheet for this account. It may be deleted, or not shared with it",
      status,
    );
  }
  if (status >= 500 || status === 408) {
    const message = `Google answered with the error ${status}${said}`;
    return onlyReads
      ? new TemporaryError(message)
      : new NoAnswerError(`${message}. ${MAY_BE_WRITTEN}`);
  }
  return new GoogleRefusal(`Google refused this${said}`, status);
}
