import type { Seen } from "./seen";

export interface RowChange {
  /** The place of the row now. */
  index: number;
  /** The columns whose cells changed. Null for a row that is new. */
  columns: number[] | null;
}

/** Comparing every pair of more rows than this would take too long. */
const MOST_PAIRS = 250_000;

/**
 * Finds the rows that were added or changed between two looks. Rows have no names
 * of their own, so it has to recognise them: rows that only moved, because
 * somebody sorted the tab or put a row in the middle, are neither.
 *
 * - A row that stands anywhere as it did before is the same row.
 * - A row that stands where one is missing, and shares a cell with it, is that
 *   row, changed. So is one elsewhere that is the same for the most part.
 * - Every other row is new. One whose cells are all emptied is gone.
 *
 * A column that is new does not make its rows changed, and neither does one that
 * was renamed, moved or deleted.
 */
export function changesBetween(before: Seen, now: Seen): RowChange[] {
  const columns = sameColumns(before.columns, now.columns);
  // The first row was written only now, or names something else altogether.
  if (columns.length === 0) return [];
  const old = new Rows(
    before,
    columns.map(([was]) => was),
  );
  const fresh = new Rows(
    now,
    columns.map(([, is]) => is),
  );
  const pairs = new Pairs(old, fresh);
  pairs.matchEqual();
  const left = pairs.unmatched();
  if (left.length === 0) return [];
  pairs.matchChanged();

  return left.map((place) => {
    const index = fresh.at[place] as number;
    const was = pairs.oldOf[place] as number;
    if (was === -1) return { index, columns: null };
    return {
      index,
      columns: columns.flatMap(([, is], column) =>
        old.cell(was, column) === fresh.cell(place, column) ? [] : is,
      ),
    };
  });
}

/** `[before, now]` for each column that is there both times. */
function sameColumns(
  before: string[],
  now: string[],
): (readonly [number, number])[] {
  const places = new Map(before.map((name, index) => [name, index]));
  const names = new Set(now);
  return now.flatMap((name, index) => {
    const was = places.get(name);
    if (was !== undefined) return [[was, index] as const];
    // A name that is gone, and a new one in its place: it was renamed.
    const old = before[index];
    return old !== undefined && !names.has(old)
      ? [[index, index] as const]
      : [];
  });
}

/** The rows that are not empty, and only the columns that can be compared. */
class Rows {
  /** Where each of them stands in the tab. */
  readonly at: number[] = [];
  /** The same for rows with the same cells. */
  readonly mark: number[] = [];

  constructor(
    private readonly seen: Seen,
    private readonly columns: number[],
  ) {
    for (let row = 0; row < seen.rows; row++) {
      const mark = this.markOf(row);
      if (mark === null) continue;
      this.at.push(row);
      this.mark.push(mark);
    }
  }

  get count() {
    return this.at.length;
  }

  cell(place: number, column: number): number {
    return this.read(this.at[place] as number, column);
  }

  filled(place: number): number {
    return this.columns.filter((_, column) => this.cell(place, column) !== 0)
      .length;
  }

  /** How many filled cells two rows have in common. */
  shared(place: number, other: Rows, otherPlace: number): number {
    return this.columns.filter((_, column) => {
      const cell = this.cell(place, column);
      return cell !== 0 && cell === other.cell(otherPlace, column);
    }).length;
  }

  private read(row: number, column: number): number {
    const { cells, columns } = this.seen;
    return cells[row * columns.length + (this.columns[column] as number)] ?? 0;
  }

  /** 53 bits, because 32 would confuse a few rows of a large tab. */
  private markOf(row: number): number | null {
    let a = 0x811c9dc5;
    let b = 0x9e3779b9;
    let isEmpty = true;
    for (let column = 0; column < this.columns.length; column++) {
      const cell = this.read(row, column);
      if (cell !== 0) isEmpty = false;
      a = Math.imul(a ^ cell, 0x01000193);
      a ^= a >>> 15;
      b = Math.imul(b ^ cell, 0x85ebca6b);
      b ^= b >>> 13;
    }
    return isEmpty ? null : (a >>> 0) * 2 ** 21 + (b >>> 11);
  }
}

/** Finds for each row now which one it was before. */
class Pairs {
  /** By the place now. -1 while it is not known, and for a new row. */
  readonly oldOf: Int32Array;
  private readonly used: Uint8Array;

  constructor(
    private readonly old: Rows,
    private readonly now: Rows,
  ) {
    this.oldOf = new Int32Array(now.count).fill(-1);
    this.used = new Uint8Array(old.count);
  }

  unmatched(): number[] {
    return [...this.oldOf.keys()].filter((place) => this.isNew(place));
  }

  /** Pairs all rows that did not change, wherever they stand now. */
  matchEqual() {
    // Most rows stand where they did, counted from the top or from the bottom.
    for (let place = 0; ; place++) {
      if (!this.pairIfEqual(place, place)) break;
    }
    for (let up = 1; ; up++) {
      if (!this.pairIfEqual(this.old.count - up, this.now.count - up)) break;
    }
    // A row that is there only once is certain. Its neighbours tell which one of
    // several equal rows is missing.
    const before = this.placesByMark(this.old, (place) => !this.used[place]);
    const now = this.placesByMark(this.now, (place) => this.isNew(place));
    for (const [mark, places] of now) {
      const were = before.get(mark);
      if (places.length === 1 && were?.length === 1) {
        this.pair(were[0] as number, places[0] as number);
      }
    }
    const last = this.now.count - 1;
    for (let place = 1; place <= last; place++) {
      const was = this.oldOf[place - 1] as number;
      if (was !== -1) this.pairIfEqual(was + 1, place);
    }
    for (let place = last - 1; place >= 0; place--) {
      const was = this.oldOf[place + 1] as number;
      if (was !== -1) this.pairIfEqual(was - 1, place);
    }
    // The others in the order they stand in.
    for (const [mark, places] of now) {
      const were = (before.get(mark) ?? []).filter((was) => !this.used[was]);
      const left = places.filter((place) => this.isNew(place));
      for (const [index, was] of were.slice(0, left.length).entries()) {
        this.pair(was, left[index] as number);
      }
    }
  }

  /** Pairs rows that changed with what they were. */
  matchChanged() {
    const left = this.unmatched();
    for (let from = 0; from < left.length; ) {
      let to = from + 1;
      while (to < left.length && left[to] === (left[to - 1] as number) + 1) {
        to++;
      }
      this.matchInPlace(left.slice(from, to));
      from = to;
    }
    // Somebody changed a row and then sorted the tab.
    this.matchAlike(
      this.unmatched(),
      [...this.used.keys()].filter((was) => !this.used[was]),
      (shared, was, now) => shared >= Math.max(was, now) * (3 / 4),
    );
  }

  /** Rows next to each other now, and those that are missing in the same place. */
  private matchInPlace(places: number[]) {
    const missing = this.missingAt(places);
    if (missing.length !== places.length) {
      // Cells that were empty may have been filled in, and say nothing.
      return this.matchAlike(
        places,
        missing,
        (shared, was) => shared >= was / 2,
      );
    }
    for (const [index, place] of places.entries()) {
      const was = missing[index] as number;
      const shared = this.old.shared(was, this.now, place);
      // Without anything in common, one was deleted and another one added. With a
      // single cell nobody can tell, and changing it is more likely.
      if (shared > 0 || this.old.filled(was) === 1) this.pair(was, place);
    }
  }

  private missingAt(places: number[]): number[] {
    const above = this.oldOf[(places[0] as number) - 1] ?? -1;
    const below = this.oldOf[(places.at(-1) as number) + 1] ?? this.old.count;
    const missing = new Set<number>();
    for (let was = above + 1; this.used[was] === 0; was++) missing.add(was);
    for (let was = below - 1; this.used[was] === 0; was--) missing.add(was);
    return [...missing].sort((a, b) => a - b);
  }

  /**
   * Pairs rows that are alike, the most alike first. `isAlike` gets how many cells
   * they share, and how many each of them has.
   */
  private matchAlike(
    places: number[],
    missing: number[],
    isAlike: (shared: number, was: number, now: number) => boolean,
  ) {
    if (places.length * missing.length > MOST_PAIRS) return;
    const alike = places.flatMap((place) => {
      const filledNow = this.now.filled(place);
      return missing.flatMap((was) => {
        const shared = this.old.shared(was, this.now, place);
        return isAlike(shared, this.old.filled(was), filledNow)
          ? [{ was, place, shared }]
          : [];
      });
    });
    for (const { was, place } of alike.sort((a, b) => b.shared - a.shared)) {
      if (!this.used[was] && this.isNew(place)) this.pair(was, place);
    }
  }

  private isNew(place: number) {
    return this.oldOf[place] === -1;
  }

  private pair(was: number, place: number) {
    this.oldOf[place] = was;
    this.used[was] = 1;
  }

  /** Whether they were paired. */
  private pairIfEqual(was: number, place: number): boolean {
    const isPair =
      this.used[was] === 0 &&
      this.isNew(place) &&
      this.old.mark[was] === this.now.mark[place];
    if (isPair) this.pair(was, place);
    return isPair;
  }

  private placesByMark(rows: Rows, wanted: (place: number) => boolean) {
    const places = new Map<number, number[]>();
    for (const [place, mark] of rows.mark.entries()) {
      if (!wanted(place)) continue;
      const same = places.get(mark);
      if (same) same.push(place);
      else places.set(mark, [place]);
    }
    return places;
  }
}
