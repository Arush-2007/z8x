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
const MAY_BE_WRITTEN = "It may have written the rows";

/** A part of a tab. Counted from 0, and without its end. An open side has no limit. */
export type GridRange = {
  sheetId: number;
  startRowIndex?: number;
  endRowIndex?: number;
  startColumnIndex?: number;
  endColumnIndex?: number;
};

/** What stands in a range, as the spreadsheet shows it. */
export interface Values {
  /** In A1 notation, with the name that the tab has now. */
  range: string;
  values: Json[][];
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
 */
const AS_SHOWN = "FORMATTED_VALUE";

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
        valueRenderOption: AS_SHOWN,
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
   * Adds rows below the last one that is filled in the first column, and returns
   * what Google made of them. It inserts them, so nothing below is overwritten,
   * and two workflows that add at the same moment do not write over each other.
   */
  async append(title: string, rows: (string | null)[][]): Promise<Values> {
    const { updates } = (await this.send({
      method: "POST",
      path: `/values/${encodeURIComponent(`${quoted(title)}!A:A`)}:append`,
      query: {
        valueInputOption: "USER_ENTERED",
        insertDataOption: "INSERT_ROWS",
        includeValuesInResponse: "true",
        responseValueRenderOption: AS_SHOWN,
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
        responseValueRenderOption: AS_SHOWN,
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
