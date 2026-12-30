import type { ResourceChange } from "@z8x/core/contracts";
import {
  type Connection,
  type FailedItem,
  type InputItem,
  NodeError,
  type NodeTools,
  type OutputItem,
  PermanentError,
} from "@z8x/core/node-format";
import { type Reading, readTabs } from "./read-tabs";
import { Spreadsheet } from "./spreadsheet";
import { lacksNames, type Table, tableOf } from "./table";

export interface Tab {
  spreadsheetId: string;
  sheetId: number;
  /** The row that names the columns, as the spreadsheet counts. */
  headingRow: number;
}

/**
 * Handles each item, and lets one that fails not fail the others. Everything else
 * that is thrown is a mistake of ours, and breaks the step.
 */
export function eachItem<Input, Output>(
  items: InputItem<Input, Output>[],
  handle: (item: InputItem<Input, Output>) => OutputItem<Output>[],
): (OutputItem<Output> | FailedItem)[] {
  return items.flatMap((item): (OutputItem<Output> | FailedItem)[] => {
    try {
      return handle(item);
    } catch (error) {
      if (error instanceof NodeError) return [item.fail(error)];
      throw error;
    }
  });
}

/**
 * Reads every tab that the items name, once for the whole list. The function that
 * it returns gives the table of an item, or throws why there is none.
 */
export async function tablesOf(
  tabs: readonly Tab[],
  connection: Connection,
  http: NodeTools["http"],
): Promise<(tab: Tab) => Table> {
  const read = new Map<string, Reading | NodeError>();
  const tables = new Map<string, Table>();
  await Promise.all(
    [...Map.groupBy(tabs, ({ spreadsheetId }) => spreadsheetId)].map(
      async ([id, sameSpreadsheet]) => {
        const sheetIds = new Set(sameSpreadsheet.map(({ sheetId }) => sheetId));
        const reading = await orError(
          readTabs(
            new Spreadsheet(id, http, connection),
            [...sheetIds].map((sheetId) => ({ sheetId })),
          ),
        );
        read.set(id, reading);
        if (reading instanceof NodeError) return;
        for (const { sheetId, headingRow } of sameSpreadsheet) {
          const values = reading.tabs.get(sheetId)?.values;
          const place = `${id}:${sheetId}:${headingRow}`;
          if (!values || tables.has(place)) continue;
          tables.set(place, tableOf(values, headingRow));
        }
      },
    ),
  );
  return ({ spreadsheetId, sheetId, headingRow }) => {
    const reading = read.get(spreadsheetId);
    if (reading instanceof NodeError) throw reading;
    const table = tables.get(`${spreadsheetId}:${sheetId}:${headingRow}`);
    if (table) {
      if (lacksNames(reading?.tabs.get(sheetId)?.values ?? [], table)) {
        throw noNames(headingRow);
      }
      return table;
    }
    throw reading?.tooLarge.includes(sheetId)
      ? new PermanentError("This tab holds more than a step can read")
      : noSuchTab();
  };
}

export const noNames = (headingRow: number) =>
  new PermanentError(
    `Row ${headingRow} of the tab must name the columns. If they stand in another row, change “Heading row”`,
  );

export const noSuchTab = () =>
  new PermanentError("This tab no longer exists. Choose it again");

/** Everything that a write did for some of the items. */
export interface Written<Output> {
  items: (OutputItem<Output> | FailedItem)[];
  changed: ResourceChange[];
}

/**
 * Writes for each group of items by itself, once no other step writes to the same
 * spreadsheet. A group that fails says so for its own items: the others may have
 * been written, and must not be sent again.
 */
export async function eachGroup<Input extends Tab, Output>(
  items: InputItem<Input, Output>[],
  groupOf: (input: Input) => string,
  write: (
    group: InputItem<Input, Output>[],
    first: Input,
  ) => Promise<Written<Output>>,
): Promise<Written<Output>> {
  const groups = Map.groupBy(items, ({ input }) => groupOf(input));
  const written = await Promise.all(
    [...groups.values()].map(async (group): Promise<Written<Output>> => {
      const [first] = group;
      if (!first) return { items: [], changed: [] };
      const result = await orError(
        inTurn(first.input.spreadsheetId, () => write(group, first.input)),
      );
      return result instanceof NodeError
        ? { items: group.map((item) => item.fail(result)), changed: [] }
        : result;
    }),
  );
  return {
    items: written.flatMap(({ items }) => items),
    changed: written.flatMap(({ changed }) => changed),
  };
}

/** Ends with the last write to each spreadsheet that somebody waits for. */
const lastWrites = new Map<string, Promise<void>>();

/**
 * Lets one step at a time read a spreadsheet and write to it. Otherwise a run of
 * another workflow could move the rows in between. This is kept in memory, because
 * there is one worker for now, like the counts of the calls.
 */
async function inTurn<Result>(
  spreadsheetId: string,
  write: () => Promise<Result>,
): Promise<Result> {
  const before = lastWrites.get(spreadsheetId);
  const mine = (async () => {
    await before;
    return write();
  })();
  const ended = mine.then(
    () => {},
    () => {},
  );
  lastWrites.set(spreadsheetId, ended);
  try {
    return await mine;
  } finally {
    if (lastWrites.get(spreadsheetId) === ended) {
      lastWrites.delete(spreadsheetId);
    }
  }
}

/** The error as a value, for work that goes on for the other items. */
export const orError = <Result>(
  work: Promise<Result>,
): Promise<Result | NodeError> =>
  work.catch((error: unknown) => {
    if (error instanceof NodeError) return error;
    throw error;
  });
