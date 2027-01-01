import { hashOf } from "../shared/google-sheets/hash";
import type { Seen } from "./seen";

export interface RowChange {
  /** The place of the row now. */
  index: number;
  /** The columns whose cells changed. Null for a row that is new. */
  columns: number[] | null;
}

export interface Changes {
  changed: RowChange[];
  /** The places that rows had before which are gone now. */
  deleted: number[];
}

/** Comparing every pair of more rows than this would take too long. */
const MOST_PAIRS = 250_000;
/** Up to so many rows, somebody may have deleted all and typed others. */
const FEW_ROWS = 10;
/** What counts as nearly all. */
const NEARLY_ALL = 3 / 4;

/**
 * Finds the rows that were added, changed or deleted between two looks. Rows have no names
 * of their own, so it has to recognise them: rows that only moved, because
 * somebody sorted the tab or put a row in the middle, are neither.
 *
 * 1. A row that stands anywhere as it did before is the same row.
 * 2. So is one with a value that no other row has in that column, before or now,
 *    such as its name or its phone number. What many rows say, such as a status
 *    or a date, does not tell which row it is.
 * 3. For a row without such a value, its place and its other cells decide. When
 *    they cannot, it is the same row: one row too few that starts a workflow is
 *    better than every row of the tab.
 *
 * Every other row is new. One whose cells are all emptied is gone.
 *
 * A column that is new does not make its rows changed, and neither does one that
 * was renamed, moved or deleted.
 */
export function changesBetween(before: Seen, now: Seen): Changes {
  const columns = sameColumns(before.columns, now.columns);
  // The first row was written only now, or names something else altogether.
  if (columns.length === 0) return { changed: [], deleted: [] };
  const old = new Rows(
    before,
    columns.map(([was]) => was),
  );
  const fresh = new Rows(
    now,
    columns.map(([, is]) => is),
  );
  const pairs = new Pairs(old, fresh, rolesOf(old, fresh, columns.length));
  pairs.matchEqual();
  const left = pairs.unmatched();
  if (left.length > 0) {
    pairs.matchByOwnValues();
    pairs.matchChanged();
  }
  const changed = left.map((place): RowChange => {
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
  const deleted = pairs.missing().map((was) => old.at[was] as number);
  return { changed, deleted };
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

  /** Where each value of a column stands, or -1 if several rows have it. */
  placesByValue(column: number): Map<number, number> {
    const places = new Map<number, number>();
    for (let place = 0; place < this.count; place++) {
      const cell = this.cell(place, column);
      if (cell !== 0) places.set(cell, places.has(cell) ? -1 : place);
    }
    return places;
  }

  /** Whether most rows have a value in this column that no other row has. */
  hasOwnValues(column: number): boolean {
    const places = [...this.placesByValue(column).values()];
    const own = places.filter((place) => place !== -1).length;
    const filled = this.at.filter((_, place) => this.cell(place, column) !== 0);
    return own * 2 > filled.length;
  }

  /** Whether a column only counts the rows: 1, 2, 3. */
  isCount(column: number): boolean {
    const counting = this.at.filter((row, place) => {
      const cell = this.cell(place, column);
      return cell === hashOf(`${row + 1}`) || cell === hashOf(`${row + 2}`);
    });
    return counting.length > 0 && counting.length >= this.count * NEARLY_ALL;
  }

  /** How often each combination of these cells is there. */
  combinations(columns: number[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (let place = 0; place < this.count; place++) {
      const cells = columns.map((column) => this.cell(place, column)).join();
      counts.set(cells, (counts.get(cells) ?? 0) + 1);
    }
    return counts;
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

/** What the cells of two rows say. An empty one does not count. */
interface Compared {
  shared: number;
  before: number;
  after: number;
  /** The columns where the old row had something else. */
  differing: number[];
}

interface ColumnRoles {
  /** Where a value that only one row has tells which row it is. */
  telling: number[];
  /** Those where most rows have a value of their own that stays, such as a name. */
  names: number[];
  /** Those that are neither counted nor worked out again each time. */
  steady: number[];
}

/** Decides what each column says about which row is which. */
function rolesOf(old: Rows, now: Rows, count: number): ColumnRoles {
  const columns = Array.from({ length: count }, (_, column) => column).filter(
    (column) => !(old.isCount(column) && now.isCount(column)),
  );
  const names = columns.filter(
    (column) =>
      old.count > 1 && old.hasOwnValues(column) && now.hasOwnValues(column),
  );
  const renewed = new Set(renewedColumns(old, now, columns, names));
  const isSteady = (column: number) => !renewed.has(column);
  return {
    telling: names.length > 0 ? names : columns,
    names: names.filter(isSteady),
    steady: columns.filter(isSteady),
  };
}

/**
 * The columns whose values are nearly all new, although the rows are the same by
 * all that other columns say. Such as a price that a formula looks up.
 */
function renewedColumns(
  old: Rows,
  now: Rows,
  columns: number[],
  names: number[],
): number[] {
  if (old.count <= FEW_ROWS || now.count < old.count * NEARLY_ALL) return [];
  const gone = names.filter((column) => {
    const values = now.placesByValue(column);
    const before = [...old.placesByValue(column).keys()];
    const left = before.filter((value) => values.has(value)).length;
    return left <= before.length * (1 - NEARLY_ALL);
  });
  if (gone.length === 0) return [];
  const others = columns.filter((column) => !names.includes(column));
  const after = now.combinations(others);
  let same = 0;
  for (const [cells, times] of old.combinations(others)) {
    same += Math.min(times, after.get(cells) ?? 0);
  }
  return same >= old.count * NEARLY_ALL ? gone : [];
}

/** Finds for each row now which one it was before. */
class Pairs {
  /** By the place now. -1 while it is not known, and for a new row. */
  readonly oldOf: Int32Array;
  private readonly used: Uint8Array;
  /** Fewer than `columns.names` once it is known which of them change often. */
  private names: number[];

  constructor(
    private readonly old: Rows,
    private readonly now: Rows,
    private readonly columns: ColumnRoles,
  ) {
    this.names = columns.names;
    this.oldOf = new Int32Array(now.count).fill(-1);
    this.used = new Uint8Array(old.count);
  }

  /** The old rows that are not paired. */
  missing(): number[] {
    return [...this.used.keys()].filter((was) => !this.used[was]);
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

  /**
   * Pairs rows by the values that only one row has. When the columns of a row
   * point to different ones, most of them decide, and then the leftmost.
   *
   * It does so twice. The first time shows which columns change in most rows, such
   * as an age in days. They then no longer speak against a pair.
   */
  matchByOwnValues() {
    // The only row of a tab is alone with everything in it.
    if (this.old.count < 2) return;
    const found = new Map<
      number,
      { was: number; place: number; votes: number }
    >();
    for (const column of this.columns.telling) {
      const before = this.old.placesByValue(column);
      for (const [value, place] of this.now.placesByValue(column)) {
        const was = before.get(value) ?? -1;
        if (was === -1 || place === -1) continue;
        if (this.used[was] || !this.isNew(place)) continue;
        const key = was * this.now.count + place;
        const pair = found.get(key) ?? { was, place, votes: 0 };
        pair.votes++;
        found.set(key, pair);
      }
    }
    // Those with as many votes stay in the order they were found in.
    const likely = [...found.values()].sort((a, b) => b.votes - a.votes);
    const tried = this.pairInOrder(likely);
    this.names = this.names.filter((column) => !this.changesInMost(column));
    for (const { was, place } of tried) {
      this.oldOf[place] = -1;
      this.used[was] = 0;
    }
    this.pairInOrder(
      likely.filter(({ was, place }) => !this.areDifferent(was, place)),
    );
  }

  /** Whether most rows that are paired have another value in this column. */
  private changesInMost(column: number): boolean {
    let pairs = 0;
    let changed = 0;
    for (const [place, was] of this.oldOf.entries()) {
      if (was === -1) continue;
      pairs++;
      if (this.old.cell(was, column) !== this.now.cell(place, column)) {
        changed++;
      }
    }
    return changed * 2 > pairs;
  }

  /** Pairs the rows that are left by their place and their other cells. */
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
      this.missing(),
      ({ shared, before, after }, was, place) =>
        this.haveSameName(was, place) ||
        (shared >= Math.max(before, after) * NEARLY_ALL &&
          this.canBeSame(was, place)),
    );
    // Nothing tells the others apart. A few may have been replaced by hand, but of
    // many only as many are new as there are more rows now.
    if (this.names.length === 0 && this.missing().length > FEW_ROWS) {
      this.matchAlike(this.unmatched(), this.missing(), () => true);
    }
  }

  /** Rows next to each other now, and those that are missing in the same place. */
  private matchInPlace(places: number[]) {
    const missing = this.missingAt(places);
    const isEven = missing.length === places.length;
    for (const [index, place] of places.entries()) {
      const was = missing[index];
      if (was === undefined) break;
      // Somebody corrected one cell, also when it is the one that tells rows apart.
      const { shared, differing } = this.compared(was, place);
      const isCorrected = shared > 1 && differing.length === 1;
      if (isCorrected || (isEven && this.canBeSame(was, place))) {
        this.pair(was, place);
      }
    }
    if (isEven) return;
    this.matchAlike(
      places.filter((place) => this.isNew(place)),
      missing.filter((was) => !this.used[was]),
      // Cells that were empty may have been filled in, and say nothing.
      ({ shared, before }, was, place) =>
        shared >= before / 2 && this.canBeSame(was, place),
    );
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
   * Pairs rows that are alike, the most alike first.
   */
  private matchAlike(
    places: number[],
    missing: number[],
    isAlike: (cells: Compared, was: number, place: number) => boolean,
  ) {
    if (places.length * missing.length > MOST_PAIRS) {
      return this.matchFromBothEnds(places, missing);
    }
    const alike = places.flatMap((place) =>
      missing.flatMap((was) => {
        const cells = this.compared(was, place);
        return isAlike(cells, was, place)
          ? [{ was, place, shared: cells.shared }]
          : [];
      }),
    );
    this.pairInOrder(alike.sort((a, b) => b.shared - a.shared));
  }

  /**
   * For too many rows to compare them all. Pairs them in their order from the top
   * and from the bottom, as far as they fit, and then those in between.
   */
  private matchFromBothEnds(places: number[], missing: number[]) {
    const most = Math.min(places.length, missing.length);
    let top = 0;
    const fit = (was: number | undefined, place: number | undefined) =>
      was !== undefined && place !== undefined && this.canBeSame(was, place);
    while (top < most && fit(missing[top], places[top])) top++;
    let bottom = 0;
    while (
      top + bottom < most &&
      fit(missing.at(-1 - bottom), places.at(-1 - bottom))
    ) {
      bottom++;
    }
    for (let index = 0; index < most; index++) {
      const isTop = index < most - bottom;
      const was = missing.at(isTop ? index : index - most) as number;
      const place = places.at(isTop ? index : index - most) as number;
      if (!this.areDifferent(was, place)) this.pair(was, place);
    }
  }

  /** Whether a row that has no value of its own may be this one, changed. */
  private canBeSame(was: number, place: number): boolean {
    // With a single cell nobody can tell, and changing it is more likely.
    if (this.old.filled(was) === 1) return true;
    if (this.areDifferent(was, place)) return false;
    const { shared, before, differing } = this.compared(was, place);
    // Every cell that it had is worked out again each time.
    if (before === 0) return true;
    if (shared === 0) return false;
    // Without a column that tells rows apart, the first one is the best guess.
    return (
      this.names.length > 0 ||
      differing.length <= 1 ||
      differing[0] !== this.columns.steady[0]
    );
  }

  /** Whether they agree in what tells rows apart, or else in the first column. */
  private haveSameName(was: number, place: number): boolean {
    const [first] = this.columns.steady;
    if (this.names.length > 0) return this.agreement(was, place) > 0;
    if (first === undefined) return false;
    const cell = this.old.cell(was, first);
    return cell !== 0 && cell === this.now.cell(place, first);
  }

  /** Whether most of their names, numbers and so on say that they are two rows. */
  private areDifferent(was: number, place: number): boolean {
    return this.agreement(was, place) < 0;
  }

  /** How many more names and numbers agree than do not. An empty one is neither. */
  private agreement(was: number, place: number): number {
    let agreement = 0;
    for (const column of this.names) {
      const old = this.old.cell(was, column);
      const now = this.now.cell(place, column);
      if (old !== 0 && now !== 0) agreement += old === now ? 1 : -1;
    }
    return agreement;
  }

  /** Compares only cells that say something about which row it is. */
  private compared(was: number, place: number): Compared {
    let shared = 0;
    let before = 0;
    let after = 0;
    const differing: number[] = [];
    for (const column of this.columns.steady) {
      const old = this.old.cell(was, column);
      const now = this.now.cell(place, column);
      if (now !== 0) after++;
      if (old === 0) continue;
      before++;
      if (old === now) shared++;
      else differing.push(column);
    }
    return { shared, before, after, differing };
  }

  /** Pairs those that are still free, and returns them. */
  private pairInOrder<Pair extends { was: number; place: number }>(
    pairs: Pair[],
  ): Pair[] {
    return pairs.filter(({ was, place }) => {
      const isFree = !this.used[was] && this.isNew(place);
      if (isFree) this.pair(was, place);
      return isFree;
    });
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
