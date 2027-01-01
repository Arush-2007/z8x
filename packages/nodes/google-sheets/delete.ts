import { limits } from "@z8x/core/limits";
import {
  BusyError,
  NoAnswerError,
  NodeError,
  PermanentError,
  TemporaryError,
} from "@z8x/core/node-format";
import { hashOf } from "../shared/google-sheets/hash";
import {
  eachGroup,
  eachItem,
  type Tab,
  tablesOf,
  type Written,
} from "../shared/google-sheets/items";
import { rowGone } from "../shared/google-sheets/places";
import { rowsThatFit } from "../shared/google-sheets/rows";
import { Spreadsheet } from "../shared/google-sheets/spreadsheet";
import { asRecord, type Table } from "../shared/google-sheets/table";
import { type Args, type Item, NOT_FOUND, type Output } from "./settings";

/** Deletes the rows that match. Those of a spreadsheet go in one request. */
export const deleteRows = ({ items, connection, tools }: Args) =>
  eachGroup(
    items,
    ({ spreadsheetId }) => spreadsheetId,
    (group, { spreadsheetId }) =>
      deleteFrom(
        new Spreadsheet(spreadsheetId, tools.http, connection),
        () =>
          tablesOf(
            group.map(({ input }) => input),
            connection,
            tools.http,
          ),
        group,
        tools.timeZone,
      ),
  );

/** What goes from one tab. The places are those in `table.rows`. */
interface Deleting {
  tab: Tab;
  table: Table;
  /** The rows that fit, and the items that want them gone. */
  rows: Map<number, Item[]>;
}

async function deleteFrom(
  spreadsheet: Spreadsheet,
  read: () => Promise<(tab: Tab) => Table>,
  items: Item[],
  timeZone: string,
): Promise<Written<Output>> {
  const tableOf = await read();
  const tabs = new Map<number, Deleting>();
  const others = eachItem(items, (item) => {
    const { input } = item;
    const table = tableOf(input);
    const found = rowsThatFit(table, input.deleteConditions, timeZone);
    if (found.length === 0) {
      return [item.output(NOT_FOUND, { branch: "not-found" })];
    }
    if (found.length > 1 && input.ifSeveralToDelete === "stop") {
      const numbers = found.slice(0, 5).map((index) => index + table.firstRow);
      throw new PermanentError(
        `${found.length} rows match, such as ${numbers.join(", ")}, so nothing was deleted. Add a condition, or choose “Delete all”`,
      );
    }
    const tab = tabs.get(input.sheetId) ?? {
      tab: input,
      table,
      rows: new Map(),
    };
    tabs.set(input.sheetId, tab);
    for (const index of found) {
      tab.rows.set(index, [...(tab.rows.get(index) ?? []), item]);
    }
    return [];
  });
  if (tabs.size === 0) return { items: others, changed: [] };
  const lost = await spreadsheet
    .deleteRows(
      [...tabs.values()].map(({ tab, table, rows }) => ({
        sheetId: tab.sheetId,
        rows: [...rows.keys()].map((index) => index + table.firstRow - 1),
        isAll: rows.size === table.rows.length,
      })),
    )
    .then(
      () => null,
      (error) => {
        if (error instanceof NoAnswerError) return error;
        throw error;
      },
    );
  const moved = await movedMeanwhile([...tabs.values()], read);
  // Without an answer, rows that are gone were deleted. A second try would not find
  // them, and go on by Not found. It is needed only while they are still there.
  if (lost && !moved) throw lost;
  if (lost && moved?.size) throw new TemporaryError(lost.message);

  const result: Written<Output> = { items: others, changed: [] };
  for (const { tab, table, rows } of tabs.values()) {
    for (const [index, wanted] of [...rows].sort(([a], [b]) => a - b)) {
      const cells = table.rows[index] ?? [];
      const rowNumber = index + table.firstRow;
      for (const item of wanted) {
        result.items.push(
          !moved || moved.has(tab.sheetId)
            ? item.fail(
                new PermanentError(
                  `Rows seem to have moved at the moment this step deleted row ${rowNumber}, so that may have been another row. Look at the version history in Google Sheets, where a deleted row can be brought back`,
                ),
              )
            : item.output(
                {
                  rowNumber,
                  row: asRecord(table.columns, cells),
                  result: "deleted",
                },
                { branch: "deleted" },
              ),
        );
      }
      // When nobody can tell, a person has to look.
      if (!moved || moved.has(tab.sheetId)) continue;
      result.changed.push(
        rowGone(spreadsheet.id, tab.sheetId, cells.map(hashOf)),
      );
    }
  }
  return result;
}

/**
 * Finds the tabs where the wrong rows may be gone. Google deletes at a place and
 * not a row, so rows can move between the reading and the deleting. Then one that
 * should be gone is still there. Null when they cannot be read.
 */
async function movedMeanwhile(
  tabs: Deleting[],
  read: () => Promise<(tab: Tab) => Table>,
): Promise<Set<number> | null> {
  const after = await afterWaiting(async () => {
    const tableOf = await read();
    return tabs.map(({ tab }) => tableOf(tab).rows);
  });
  if (!after) return null;
  return new Set(
    tabs.flatMap(({ tab, table, rows }, n) => {
      const before = countOf(table.rows);
      const wanted = countOf(
        [...rows.keys()].map((at) => table.rows[at] ?? []),
      );
      const now = countOf(after[n] ?? []);
      const isStillThere = [...wanted].some(
        ([row, times]) => (now.get(row) ?? 0) > (before.get(row) ?? 0) - times,
      );
      return isStillThere ? [tab.sheetId] : [];
    }),
  );
}

/**
 * Reads once more, and waits here when there is no room for that now: the engine
 * would run the whole step again. Undefined when it does not work at all.
 */
async function afterWaiting<Result>(
  read: () => Promise<Result>,
): Promise<Result | undefined> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof NodeError)) throw error;
      const isPassing =
        error instanceof BusyError || error instanceof TemporaryError;
      if (!isPassing || tries === limits.triesPerStep) return undefined;
      const ms = error instanceof BusyError ? error.retryAfterMs : 1_000;
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
  }
}

/** How often each row is there. */
function countOf(rows: string[][]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const text = JSON.stringify(row);
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return counts;
}
