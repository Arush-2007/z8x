import type {
  HttpRequest,
  HttpResponse,
  Json,
  JsonObject,
} from "@z8x/core/contracts";
import { AnswerTooLargeError } from "@z8x/core/node-format";

interface Tab {
  sheetId: number;
  title: string;
  /** Row by row, as text. Row 1 holds the names of the columns. */
  rows: string[][];
  /** How many rows the grid has, also empty ones. */
  rowCount: number;
  /** Such as `OBJECT` for a tab with only a chart. */
  sheetType: string;
  /** What stands under “Conditional formatting”, as Google keeps it. */
  colourRules: Json[];
}

interface GridRange {
  sheetId?: number;
  startRowIndex?: number;
  endRowIndex?: number;
  startColumnIndex?: number;
  endColumnIndex?: number;
}

export interface Call {
  /** Such as `read`, `tabs`, `append`, `insert`, `update`, `rules` or `format`. */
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
        sheetType: tab.sheetType ?? "GRID",
        colourRules: tab.colourRules ?? [],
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
          "": holds(request.query, "conditionalFormats") ? "rules" : "tabs",
          "/values:batchGetByDataFilter": "read",
          "/values:batchUpdateByDataFilter": "update",
          ":batchUpdate": holds(request.body, "ConditionalFormatRule")
            ? "format"
            : "insert",
        }[path] ?? path);
    const call = { what, request };
    this.calls.push(call);
    const other = await this.intercept(call);
    if (other) return other;

    const tabs = this.spreadsheets.get(id);
    if (!tabs) return refusal(404, "Requested entity was not found.");
    // As it travels, without anything that JSON cannot hold.
    const body = structuredClone(request.body ?? {}) as Record<string, unknown>;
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
        sheets: tabs.map(({ sheetId, title, sheetType, rowCount }) => ({
          properties: {
            sheetId,
            title,
            sheetType,
            gridProperties: { rowCount },
          },
        })),
      });
    }
    if (what === "rules") {
      return ok({
        sheets: tabs.map(({ sheetId, rowCount, colourRules }) => ({
          properties: {
            ...(sheetId !== 0 && { sheetId }),
            gridProperties: { rowCount },
          },
          ...(colourRules.length > 0 && { conditionalFormats: colourRules }),
        })),
      });
    }
    if (what === "format") {
      const requests = body.requests as {
        deleteConditionalFormatRule?: { sheetId: number; index: number };
        addConditionalFormatRule?: {
          index: number;
          rule: JsonObject & { ranges: { sheetId: number }[] };
        };
      }[];
      // All or nothing, so the work is done on copies.
      const rules = new Map(tabs.map((tab) => [tab, [...tab.colourRules]]));
      const replies: Json[] = [];
      for (const one of requests) {
        const { deleteConditionalFormatRule, ...request } = one;
        const { index = 0, rule } = request.addConditionalFormatRule ?? {};
        const sheetId =
          deleteConditionalFormatRule?.sheetId ?? rule?.ranges[0]?.sheetId;
        const tab = tabs.find((tab) => tab.sheetId === sheetId);
        const list = tab && rules.get(tab);
        if (!list) return refusal(400, `No grid with id: ${sheetId}`);
        if (deleteConditionalFormatRule) {
          const { index } = deleteConditionalFormatRule;
          const [gone] = list.splice(index, 1);
          if (!gone) return refusal(400, `No conditional format on ${index}`);
          replies.push({ deleteConditionalFormatRule: { rule: gone } });
        } else {
          if (index > list.length) return refusal(400, "Index out of bounds");
          if (!hasAllowedFormat(rule)) {
            return refusal(
              400,
              `Invalid requests[${requests.indexOf(one)}].addConditionalFormatRule: ConditionalFormatRule.format only supports bold, italic, strikethrough, foreground color and background color.`,
            );
          }
          list.splice(index, 0, asKept(rule ?? {}));
          replies.push({});
        }
      }
      for (const [tab, list] of rules) tab.colourRules = list;
      return ok({ replies });
    }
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
            ...shown(read(tab, gridRange)),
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
        .replace(/!A:A:append$/, "");
      const tab = tabs.find(({ title }) => quote(title) === name);
      if (!tab) {
        return refusal(400, `Unable to parse range: ${name}!A:A`);
      }
      const values = body.values as (string | null)[][];
      const at = tab.rows.findLastIndex((row) => row[0]) + 1;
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
            ...shown(read(tab, range)),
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
          updatedData: shown(read(tab, gridRange)),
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
        tab.rowCount += count;
      }
      return ok({ replies: requests.map(() => ({})) });
    }
    throw new Error(`The stand-in for Google does not know ${path}`);
  }
}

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

/** Without the empty cells at the end of a row, and the empty rows at the end. */
function shown(rows: string[][]): { values?: string[][] } {
  const values = rows.map((row) =>
    row.slice(0, row.findLastIndex((cell) => cell !== "") + 1),
  );
  const last = values.findLastIndex((row) => row.length > 0);
  return last === -1 ? {} : { values: values.slice(0, last + 1) };
}

/** What a cell shows after somebody typed this. */
function entered(text: string): string {
  if (text.startsWith("'")) return text.slice(1);
  if (/^[=+]/.test(text)) return "#A FORMULA";
  if (/^-?\d+(\.\d+)?$/.test(text)) return String(Number(text));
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
