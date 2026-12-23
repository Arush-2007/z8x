import type { Json } from "@z8x/core/contracts";
import {
  AnswerTooLargeError,
  PermanentError,
  TemporaryError,
} from "@z8x/core/node-format";
import { startOf } from "./places";
import { GoogleRefusal, type GridRange, type Spreadsheet } from "./spreadsheet";

/** Google recommends staying below this. The web client takes in 5 MB. */
const BYTES_AT_ONCE = 2_000_000;
/** The first part of a tab whose size is not known. */
const FIRST_ROWS = 1_000;
/** Reading more would take longer than a look may, and use up the account's minute. */
const MOST_REQUESTS = 20;

/** A tab to read, and how large it was the last time. */
export interface WantedTab {
  sheetId: number;
  known?: { rows: number; bytes: number };
}

export interface ReadTab {
  title: string;
  /** Row by row, from the first one. Empty cells and rows at the end are left out. */
  values: Json[][];
  /** About how large the answer was. */
  bytes: number;
}

export interface Reading {
  tabs: Map<number, ReadTab>;
  /** These do not exist any more. */
  missing: number[];
  /** These hold more than can be read. */
  tooLarge: number[];
}

/**
 * Reads whole tabs in as few requests as it can, which is normally one. Tabs that
 * together are too much for one answer are read one after the other, and a tab
 * that is too much by itself in blocks of rows.
 */
export async function readTabs(
  spreadsheet: Spreadsheet,
  wanted: WantedTab[],
): Promise<Reading> {
  const reader = new Reader(spreadsheet);
  const isLarge = ({ known }: WantedTab) => (known?.bytes ?? 0) > BYTES_AT_ONCE;
  for (const group of packed(wanted.filter((tab) => !isLarge(tab)))) {
    await reader.together(group);
  }
  for (const tab of wanted.filter(isLarge)) await reader.inBlocks(tab);
  return reader;
}

/** Puts tabs together for as long as they fit into one answer. */
function packed(tabs: WantedTab[]): WantedTab[][] {
  const groups: WantedTab[][] = [];
  let left = 0;
  for (const tab of tabs) {
    const bytes = tab.known?.bytes ?? 0;
    if (groups.length === 0 || bytes > left) {
      groups.push([]);
      left = BYTES_AT_ONCE;
    }
    groups.at(-1)?.push(tab);
    left -= bytes;
  }
  return groups;
}

class Reader implements Reading {
  readonly tabs = new Map<number, ReadTab>();
  readonly missing: number[] = [];
  readonly tooLarge: number[] = [];
  private requests = 0;
  private existing: ReturnType<Spreadsheet["tabs"]> | undefined;

  constructor(private readonly spreadsheet: Spreadsheet) {}

  async together(wanted: WantedTab[]): Promise<void> {
    const [first] = wanted;
    if (!first) return;
    try {
      const parts = await this.read(wanted.map(({ sheetId }) => ({ sheetId })));
      for (const [index, { sheetId }] of wanted.entries()) {
        const part = parts[index];
        if (part) this.found(sheetId, part.range, part.values);
        else this.missing.push(sheetId);
      }
    } catch (error) {
      if (error instanceof AnswerTooLargeError) {
        if (wanted.length === 1) return this.inBlocks(first);
        const half = Math.ceil(wanted.length / 2);
        await this.together(wanted.slice(0, half));
        return this.together(wanted.slice(half));
      }
      if (!(error instanceof GoogleRefusal && error.status === 400)) {
        throw error;
      }
      // One tab that is gone makes Google refuse them all.
      const existing = await this.allTabs();
      const left = wanted.filter(({ sheetId }) => existing.has(sheetId));
      if (left.length === wanted.length) throw error;
      this.missing.push(
        ...wanted
          .filter((tab) => !left.includes(tab))
          .map((tab) => tab.sheetId),
      );
      await this.together(left);
    }
  }

  /**
   * Reads one tab from the top to the bottom. Each block is as many rows as fit,
   * going by the ones before it.
   */
  async inBlocks({ sheetId, known }: WantedTab): Promise<void> {
    const tab = (await this.allTabs()).get(sheetId);
    if (!tab) {
      this.missing.push(sheetId);
      return;
    }
    const values: Json[][] = [];
    let bytes = 0;
    let atOnce = known ? rowsThatFit(known.rows, known.bytes) : FIRST_ROWS;
    let range = "";

    for (let done = false; !done; ) {
      if (this.requests >= MOST_REQUESTS) {
        this.tooLarge.push(sheetId);
        return;
      }
      // Begins with the last row of the block before.
      const start = Math.max(values.length - 1, 0);
      const end = start + atOnce + 1;
      const isLast = end >= tab.rowCount;
      let block: Json[][];
      try {
        const [part] = await this.read([
          {
            sheetId,
            startRowIndex: start,
            // The last one has no end, for rows that were added meanwhile.
            ...(!isLast && { endRowIndex: end }),
          },
        ]);
        range ||= part?.range ?? "";
        block = part?.values ?? [];
      } catch (error) {
        if (error instanceof AnswerTooLargeError) {
          if (atOnce === 1) {
            throw new PermanentError(
              `Row ${start + 2} of the tab “${tab.title}” holds too much text`,
            );
          }
          atOnce = Math.max(1, Math.floor(Math.min(atOnce, tab.rowCount) / 4));
          continue;
        }
        // It existed a moment ago, so somebody is taking rows or the tab away.
        throw error instanceof GoogleRefusal && error.status === 400
          ? moved()
          : error;
      }
      if (values.length > 0) {
        const again = JSON.stringify(block.shift() ?? []);
        if (again !== JSON.stringify(values.at(-1))) throw moved();
      }
      const size = sizeOf(block);
      bytes += size;
      values.push(...block);
      if (isLast) {
        done = true;
      } else {
        // Google leaves out empty rows at the end, and the next block counts them.
        while (values.length < end) values.push([]);
        atOnce = Math.min(atOnce * 8, rowsThatFit(values.length, bytes));
      }
    }
    this.found(sheetId, range, values, bytes);
  }

  private found(
    sheetId: number,
    range: string,
    values: Json[][],
    bytes = sizeOf(values),
  ) {
    const title = startOf(range)?.title ?? "";
    this.tabs.set(sheetId, { title, values, bytes });
  }

  private read(ranges: GridRange[]) {
    this.requests++;
    return this.spreadsheet.read(ranges);
  }

  /** Asked for at most once, and only when something is unusual. */
  private allTabs() {
    this.existing ??= this.spreadsheet.tabs();
    return this.existing;
  }
}

const rowsThatFit = (rows: number, bytes: number) =>
  bytes === 0
    ? Number.MAX_SAFE_INTEGER
    : Math.max(1, Math.floor((rows * BYTES_AT_ONCE) / bytes));

const sizeOf = (values: Json[][]) =>
  new TextEncoder().encode(JSON.stringify(values)).length;

/** Blocks that were read at different moments would not fit together. */
const moved = () =>
  new TemporaryError("Somebody moved rows while the tab was read");
