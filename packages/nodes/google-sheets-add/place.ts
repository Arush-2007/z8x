import { limits } from "@z8x/core/limits";
import {
  BusyError,
  NoAnswerError,
  NodeError,
  PermanentError,
  TemporaryError,
} from "@z8x/core/node-format";
import {
  eachItem,
  type Tab,
  type Written,
} from "../shared/google-sheets/items";
import { cellChange } from "../shared/google-sheets/places";
import { rowsThatFit } from "../shared/google-sheets/rows";
import type { Spreadsheet, Values } from "../shared/google-sheets/spreadsheet";
import {
  asRecord,
  FIRST_ROW,
  isBlank,
  type Table,
  textOf,
} from "../shared/google-sheets/table";
import { type Item, type Output, rowOf } from "./row";

/** A row of the tab as it will be. */
interface Row {
  cells: string[];
  /** Only for a row that this step adds. */
  added?: {
    /** Null for an empty row above another one. */
    item: Item | null;
    values: (string | null)[];
    /** Whether it stands under a row that fits. If not, it is at the end. */
    isInGroup: boolean;
  };
}
type Added = Row & Required<Pick<Row, "added">>;

/** Rows to add that stand directly below each other. */
interface Block {
  /** The place of the first one in the table as it will be. */
  first: number;
  rows: Added[];
}

/**
 * Adds each row under the last one that fits its conditions, or at the end. The
 * rows are put in first and filled after that, because Google cannot do both in
 * one request.
 */
export async function placeIn(
  spreadsheet: Spreadsheet,
  read: () => Promise<(tab: Tab) => Table>,
  { sheetId }: Tab,
  items: Item[],
  timeZone: string,
): Promise<Written<Output>> {
  const readTable = async () =>
    (await read())({ spreadsheetId: spreadsheet.id, sheetId });
  const table = await readTable();
  const { columns } = table;
  const rows: Row[] = table.rows.map((cells) => ({ cells }));
  const failed = eachItem(items, (item) => {
    addTo(rows, columns, item, timeZone);
    return [];
  });
  const blocks = blocksOf(rows);
  if (blocks.length === 0) return { items: failed, changed: [] };

  await spreadsheet.insertRows(
    sheetId,
    blocks.flatMap(({ first, rows }) =>
      rows.map(({ added }, n) => ({
        rowIndex: first + n + FIRST_ROW - 1,
        // A new group must not look like the last row of the one above it.
        looksLikeAbove: added.isInGroup,
      })),
    ),
  );
  const written = await fill(
    spreadsheet,
    sheetId,
    columns,
    blocks,
    async () => {
      const now = await readTable();
      const seen = blocks.map(
        (block): Done => ({
          ...block,
          above: rows[block.first - 1]?.cells,
          cells: [undefined, ...block.rows].map(
            (_, row) =>
              now.rows[block.first - 1 + row] ?? columns.map(() => ""),
          ),
        }),
      );
      return (
        columns.length === now.columns.length &&
        isSame(columns, now.columns) &&
        seen.every(({ cells: [, ...added] }) => added.every(isBlank)) &&
        (await movedMeanwhile(seen, table, async () => now)).size === 0
      );
    },
  );
  const done = blocks.map(
    (block, n): Done => ({
      ...block,
      above: rows[block.first - 1]?.cells,
      cells: [...block.rows.keys(), block.rows.length].map((row) =>
        columns.map((_, column) => textOf(written[n]?.values[row]?.[column])),
      ),
    }),
  );
  const moved = await movedMeanwhile(done, table, readTable);

  const result: Written<Output> = { items: failed, changed: [] };
  for (const [n, { first, rows, cells }] of done.entries()) {
    for (const [at, { added }] of rows.entries()) {
      if (!added.item) continue;
      const rowNumber = first + at + FIRST_ROW;
      const now = cells[at + 1] ?? [];
      result.items.push(
        moved.has(n)
          ? added.item.fail(
              new PermanentError(
                `Rows seem to have moved at the moment this step wrote, so row ${rowNumber} may not be where it belongs, or may have been somebody else's. Check that row, and look for an empty one near it`,
              ),
            )
          : added.item.output({ rowNumber, row: asRecord(columns, now) }),
      );
      result.changed.push(
        ...now.flatMap((value, column) =>
          value === "" || (moved.has(n) && added.values[column] === null)
            ? []
            : cellChange(spreadsheet.id, sheetId, rowNumber, column, value),
        ),
      );
    }
  }
  return result;
}

/** Puts the row of an item where it belongs, so the next items can join it. */
function addTo(
  rows: Row[],
  columns: string[],
  item: Item,
  timeZone: string,
): void {
  const { position, conditions = [], emptyRowAbove, values } = item.input;
  const row = rowOf(columns, values);
  const group =
    position === "under-group"
      ? rowsThatFit(
          { columns, rows: rows.map(({ cells }) => cells) },
          conditions,
          timeZone,
        ).at(-1)
      : undefined;
  const isInGroup = group !== undefined;
  const added: Row[] = [
    {
      cells: columns.map((_, column) => asShown(row[column] ?? "")),
      added: { item, values: row, isInGroup },
    },
  ];
  // Nothing stands above the first row of a tab but the names.
  if (!isInGroup && emptyRowAbove && rows.length > 0) {
    added.unshift({
      cells: columns.map(() => ""),
      added: { item: null, values: columns.map(() => null), isInGroup },
    });
  }
  rows.splice(isInGroup ? group + 1 : rows.length, 0, ...added);
}

/** Without the apostrophe that only tells Google to take it as text. */
const asShown = (typed: string) => typed.replace(/^'/, "").trim();

function blocksOf(rows: Row[]): Block[] {
  const blocks: Block[] = [];
  for (const [index, { cells, added }] of rows.entries()) {
    if (!added) continue;
    const last = blocks.at(-1);
    if (last && last.first + last.rows.length === index) {
      last.rows.push({ cells, added });
    } else {
      blocks.push({ first: index, rows: [{ cells, added }] });
    }
  }
  return blocks;
}

/**
 * Fills the new rows. Each range begins with the row above them, which stays as
 * it is, so that the answer tells whether they are still where they were put.
 *
 * When Google is busy or cannot be reached, it waits here. The engine would run
 * the whole step again, and put in the empty rows once more.
 */
async function fill(
  spreadsheet: Spreadsheet,
  sheetId: number,
  columns: string[],
  blocks: Block[],
  areInPlace: () => Promise<boolean>,
): Promise<(Values | undefined)[]> {
  const parts = blocks.map(({ first, rows }) => ({
    range: {
      sheetId,
      startRowIndex: first + FIRST_ROW - 2,
      endRowIndex: first + FIRST_ROW - 1 + rows.length,
      startColumnIndex: 0,
      endColumnIndex: columns.length,
    },
    values: [columns.map(() => null), ...rows.map(({ added }) => added.values)],
  }));
  const numbers = blocks.flatMap(({ first, rows }) =>
    rows.map((_, n) => first + n + FIRST_ROW),
  );
  const [which, them] =
    numbers.length === 1
      ? [`row ${numbers[0]}, and it is still empty`, "it"]
      : [`rows ${numbers.join(", ")}, and they are still empty`, "them"];

  for (let tries = 1; ; tries += 1) {
    try {
      // Somebody had time to move the rows. Then this would write over others.
      if (tries > 1 && !(await areInPlace())) {
        throw new PermanentError(
          "Rows moved while this step waited for Google, so its empty rows may now have other numbers",
        );
      }
      return await spreadsheet.write(parts);
    } catch (error) {
      if (!(error instanceof NodeError) || error instanceof NoAnswerError) {
        throw error;
      }
      // Both are certain that nothing was written.
      const mayWorkLater =
        error instanceof BusyError || error instanceof TemporaryError;
      if (mayWorkLater && tries < limits.triesPerStep) {
        await waitFor(
          error instanceof BusyError
            ? error.retryAfterMs
            : FIRST_WAIT_MS * 2 ** (tries - 1),
        );
        continue;
      }
      throw new PermanentError(
        `${error.message}. This step has already put in ${which}. Delete ${them}, and run the step again`,
      );
    }
  }
}

/** Doubled after each try that could not reach Google. */
const FIRST_WAIT_MS = 2_000;

const waitFor = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

interface Done extends Block {
  /** The row above them, as it was read. The names of the columns are none. */
  above?: string[];
  /** What Google showed after the writing: the row above, and then each new one. */
  cells: string[][];
}

/**
 * Finds the blocks that may stand in the wrong place, by their place in the list.
 * Google writes to a place and not to a row, so rows can move between the reading
 * and the writing. The row above is then another one. A formula in it can change
 * as well, and it needs another look to see which one it is.
 */
async function movedMeanwhile(
  blocks: Done[],
  before: Table,
  read: () => Promise<Table>,
): Promise<Set<number>> {
  const suspects = [...blocks.entries()].flatMap(([n, block]) => {
    const { above, cells } = block;
    const [now = []] = cells;
    return above === undefined || isSame(above, now)
      ? []
      : [{ ...block, n, above, now }];
  });
  if (suspects.length === 0) return new Set();
  let after: string[][] | undefined;
  try {
    after = (await read()).rows;
  } catch (error) {
    if (!(error instanceof NodeError)) throw error;
    // Nobody knows, and the rows are written. So a person has to look.
  }
  return new Set(
    suspects.flatMap(({ n, first, rows, above, cells, now }) => {
      const hasMoved =
        after === undefined ||
        isBlank(now) ||
        // Another row that was there before stands above, or ours is elsewhere.
        before.rows.some((row) => row !== above && isSame(row, now)) ||
        after.some((row, at) => at !== first - 1 && isSame(above, row)) ||
        // The first new row was not empty, so it was written over ours.
        rows[0]?.added.values.some(
          (value, column) =>
            value === null &&
            above[column] !== "" &&
            above[column] === cells[1]?.[column],
        );
      return hasMoved ? [n] : [];
    }),
  );
}

const isSame = (a: readonly string[], b: readonly string[]) =>
  a.every((cell, column) => cell === b[column]);
