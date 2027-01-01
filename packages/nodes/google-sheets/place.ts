import { limits } from "@z8x/core/limits";
import {
  BusyError,
  type Connection,
  NoAnswerError,
  NodeError,
  type NodeTools,
  PermanentError,
  SignInExpiredError,
  TemporaryError,
} from "@z8x/core/node-format";
import {
  eachItem,
  type Tab,
  tablesOf,
  type Written,
} from "../shared/google-sheets/items";
import { cellChange } from "../shared/google-sheets/places";
import { rowsThatFit } from "../shared/google-sheets/rows";
import { Spreadsheet, type Values } from "../shared/google-sheets/spreadsheet";
import {
  asRecord,
  isBlank,
  type Table,
  textOf,
} from "../shared/google-sheets/table";
import { newRow } from "./row";
import { canBeThere, type Item, type Output } from "./settings";

/** What the step gives for a row that it added. */
export const addedRow = (
  { input, output }: Item,
  rowNumber: number,
  row: Output["row"],
) =>
  output(
    { rowNumber, row, result: "added" },
    canBeThere(input) ? { branch: "added" } : undefined,
  );

/** A row of the tab as it will be. */
interface Row {
  cells: string[];
  /** Only for a row that this step adds. */
  added?: {
    item: Item;
    values: (string | null)[];
    /** The row that fits its conditions, if it stands under one. */
    under?: Row;
  };
}
type Added = Row & Required<Pick<Row, "added">>;

/** Rows to add that stand directly below each other. */
interface Block {
  /** The place of the first one in the table as it will be. */
  first: number;
  rows: Added[];
  /** The row above them, as it was read. The names of the columns are none. */
  above?: string[];
  /** The row below them. The last ones have none. */
  below?: string[];
}

/**
 * Adds each row where it belongs: at the top, under one that fits its conditions,
 * or at the end. The rows are put in first and filled after that, because Google
 * cannot do both in one request.
 */
export async function placeIn(
  tab: Tab,
  items: Item[],
  opened: Connection,
  { http, halfway, timeZone }: NodeTools,
  /** The tab as it is, if somebody has just read it. */
  read?: Table,
): Promise<Written<Output>> {
  const { spreadsheetId, sheetId } = tab;
  // Another one once it is renewed. So everything below asks for it anew.
  let connection = opened;
  const spreadsheet = () => new Spreadsheet(spreadsheetId, http, connection);
  const readTable = async () => (await tablesOf([tab], connection, http))(tab);
  const table = read ?? (await readTable());
  const { columns, firstRow } = table;
  const rows: Row[] = table.rows.map((cells) => ({ cells }));
  let copies = 0;
  const failed = eachItem(items, (item) => {
    const places = placesFor(rows, table, item, timeZone);
    if (item.input.insertAfter === "every") copies += places.length;
    if (copies <= limits.rowsAddedPerStep) {
      for (const place of places) putInto(rows, columns, item, place);
    }
    return [];
  });
  if (copies > limits.rowsAddedPerStep) {
    throw new PermanentError(
      `So many rows match that this step would add more than ${limits.rowsAddedPerStep.toLocaleString("en")} at once, so it added none. Add a condition, or choose “After the last match”`,
    );
  }
  const blocks = blocksOf(rows);
  if (blocks.length === 0) return { items: failed, changed: [] };

  await spreadsheet().insertRows(
    sheetId,
    blocks.flatMap(({ first, rows }) =>
      rows.map(({ added }, n) => ({
        rowIndex: first + n + firstRow - 1,
        // A new group must not look like the last row of the one above it, and the
        // top row not like the names of the columns.
        looksLikeAbove: added.under !== undefined,
      })),
    ),
  );
  const written = await fill(sheetId, table, blocks, {
    write: (parts) => spreadsheet().write(parts),
    renewLogin: async () => {
      connection = await halfway.renewLogin();
    },
    wait: halfway.wait,
    areInPlace: async () => {
      const now = await readTable();
      const seen = blocks.map(
        (block): Done => ({
          ...block,
          cells: [undefined, ...block.rows, undefined].map(
            (_, row) =>
              now.rows[block.first - 1 + row] ?? columns.map(() => ""),
          ),
        }),
      );
      return (
        columns.length === now.columns.length &&
        isSame(columns, now.columns) &&
        seen.every(({ cells }) => cells.slice(1, -1).every(isBlank)) &&
        (await movedMeanwhile(seen, table, async () => now)).size === 0
      );
    },
  });
  const done = blocks.map(
    (block, n): Done => ({
      ...block,
      cells: [undefined, ...block.rows, undefined].map((_, row) =>
        columns.map((_, column) => textOf(written[n]?.values[row]?.[column])),
      ),
    }),
  );
  const moved = await movedMeanwhile(done, table, readTable);

  const result: Written<Output> = { items: failed, changed: [] };
  for (const [n, { first, rows, cells }] of done.entries()) {
    for (const [at, { added }] of rows.entries()) {
      const rowNumber = first + at + firstRow;
      const now = cells[at + 1] ?? [];
      result.items.push(
        moved.has(n)
          ? added.item.fail(
              new PermanentError(
                `Rows seem to have moved at the moment this step wrote, so row ${rowNumber} may not be where it belongs, or may have been somebody else's. Check that row, and look for an empty one near it`,
              ),
            )
          : addedRow(added.item, rowNumber, asRecord(columns, now)),
      );
      result.changed.push(
        ...now.flatMap((value, column) =>
          value === "" || (moved.has(n) && added.values[column] === null)
            ? []
            : cellChange(spreadsheetId, sheetId, rowNumber, column, value),
        ),
      );
    }
  }
  return result;
}

/** The row that an item goes under, or the edge of the tab. */
type Place = Row | "top" | "bottom";

function placesFor(
  rows: readonly Row[],
  { columns, firstRow }: Table,
  { input }: Item,
  timeZone: string,
): Place[] {
  const { position, groupConditions, insertAfter } = input;
  if (position !== "under-group") return [position];
  const among =
    insertAfter === "last"
      ? // The next items can join a group that this one begins.
        rows
      : // Otherwise each item would find those of the items before it as well.
        rows.filter(({ added }) => !added);
  const found = rowsThatFit(
    { columns, rows: among.map(({ cells }) => cells), firstRow },
    groupConditions,
    timeZone,
  ).flatMap((index) => among[index] ?? []);
  const [last] = found.slice(-1);
  if (!last) return ["bottom"];
  return insertAfter === "last" ? [last] : found;
}

/** Puts in the row of an item, so that its number counts for the next one. */
function putInto(
  rows: Row[],
  columns: string[],
  item: Item,
  place: Place,
): void {
  const values = newRow(
    columns,
    item.input,
    rows.map(({ cells }) => cells),
  );
  const under = typeof place === "object" ? place : undefined;
  let at = place === "top" ? 0 : rows.length;
  if (under) {
    at = rows.indexOf(under) + 1;
    // Below those of the items before this one, so that they keep their order.
    while (rows[at]?.added?.under === under) at++;
  }
  rows.splice(at, 0, {
    cells: values.map(asShown),
    added: { item, values, under },
  });
}

/** Without the apostrophe that only tells Google to take it as text. */
export const asShown = (typed: string | null) =>
  (typed ?? "").replace(/^'/, "").trim();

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
  return blocks.map((block) => ({
    ...block,
    above: rows[block.first - 1]?.cells,
    below: rows[block.first + block.rows.length]?.cells,
  }));
}

/** What `fill` needs for trying again. */
interface Halfway {
  write: Spreadsheet["write"];
  /** The other three use the new login from then on. */
  renewLogin(): Promise<void>;
  /** False when the worker is stopping. */
  wait(ms: number): Promise<boolean>;
  /** Whether the rows are still empty, and still where they were put. */
  areInPlace(): Promise<boolean>;
}

/**
 * Fills the new rows. Each range begins with the row above them and ends with the
 * one below, if there is one. Those stay as they are, so that the answer tells whether the new ones
 * are still where they were put.
 *
 * When Google is busy, cannot be reached or refuses an old login, it tries again
 * here. The engine would run the whole step again, and put in the empty rows once
 * more. So nothing that the engine tries again may leave this function.
 */
async function fill(
  sheetId: number,
  { columns, firstRow }: Table,
  blocks: Block[],
  { write, renewLogin, wait, areInPlace }: Halfway,
): Promise<(Values | undefined)[]> {
  const parts = blocks.map(({ first, rows, below }) => ({
    range: {
      sheetId,
      startRowIndex: first + firstRow - 2,
      endRowIndex: first + firstRow - 1 + rows.length + (below ? 1 : 0),
      startColumnIndex: 0,
      endColumnIndex: columns.length,
    },
    values: [
      columns.map(() => null),
      ...rows.map(({ added }) => added.values),
      ...(below ? [columns.map(() => null)] : []),
    ],
  }));
  const numbers = blocks.flatMap(({ first, rows }) =>
    rows.map((_, n) => first + n + firstRow),
  );
  const [which, them] =
    numbers.length === 1
      ? [`row ${numbers[0]}, and it is still empty`, "it"]
      : [`rows ${numbers.join(", ")}, and they are still empty`, "them"];

  let tries = 1;
  let login: "accepted" | "to-renew" | "renewed" = "accepted";
  for (let isFirst = true; ; isFirst = false) {
    try {
      if (login === "to-renew") {
        await renewLogin();
        login = "renewed";
      }
      // Somebody had time to move the rows. Then this would write over others.
      if (!isFirst && !(await areInPlace())) {
        throw new PermanentError(
          "Rows moved while this step waited for Google, so its empty rows may now have other numbers",
        );
      }
      return await write(parts);
    } catch (error) {
      if (!(error instanceof NodeError) || error instanceof NoAnswerError) {
        throw error;
      }
      // All that follow are certain that nothing was written.
      if (error instanceof SignInExpiredError && login === "accepted") {
        login = "to-renew";
        continue;
      }
      let why = error.message.replace(/\.$/, "");
      const mayWorkLater =
        error instanceof BusyError || error instanceof TemporaryError;
      if (mayWorkLater && tries < limits.triesPerStep) {
        const hasWaited = await wait(
          error instanceof BusyError
            ? error.retryAfterMs
            : FIRST_WAIT_MS * 2 ** (tries - 1),
        );
        tries += 1;
        if (hasWaited) continue;
        why = "The worker stopped while this step waited for Google";
      }
      throw new PermanentError(
        `${why}. This step has already put in ${which}. Delete ${them}, and run the step again`,
      );
    }
  }
}

/** Doubled after each try that could not reach Google. */
const FIRST_WAIT_MS = 2_000;

interface Done extends Block {
  /** What Google showed after the writing: the row above, each new one, and the row below. */
  cells: string[][];
}

/**
 * Finds the blocks that may stand in the wrong place, by their place in the list.
 * Google writes to a place and not to a row, so rows can move between the reading
 * and the writing. The row above is then another one, or the one below when
 * somebody took a new row away. A formula in them can change as well, and it needs
 * another look to see which one it is.
 */
async function movedMeanwhile(
  blocks: Done[],
  before: Table,
  read: () => Promise<Table>,
): Promise<Set<number>> {
  const suspects = [...blocks.entries()].flatMap(([n, block]) => {
    const { first, rows, above, below, cells } = block;
    return [
      {
        place: first - 1,
        was: above,
        now: cells[0] ?? [],
        ours: rows[0],
        written: cells[1],
      },
      {
        place: first + rows.length,
        was: below,
        now: cells.at(-1) ?? [],
        ours: rows.at(-1),
        written: cells.at(-2),
      },
    ].flatMap(({ was, ...beside }) =>
      was === undefined || isSame(was, beside.now)
        ? []
        : [{ ...beside, n, was }],
    );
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
    suspects.flatMap(({ n, place, was, now, ours, written }) => {
      const hasMoved =
        after === undefined ||
        isBlank(now) ||
        // Another row that was there before stands here, or this one is elsewhere.
        before.rows.some((row) => row !== was && isSame(row, now)) ||
        after.some((row, at) => at !== place && isSame(was, row)) ||
        // The new row beside it was not empty, so it was written over this one.
        ours?.added.values.some(
          (value, column) =>
            value === null &&
            was[column] !== "" &&
            was[column] === written?.[column],
        );
      return hasMoved ? [n] : [];
    }),
  );
}

const isSame = (a: readonly string[], b: readonly string[]) =>
  a.every((cell, column) => cell === b[column]);
