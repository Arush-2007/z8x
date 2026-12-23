import type { Table } from "../shared/google-sheets/table";

/** What a look keeps of a tab: a short hash of each cell, and no text of it. */
export interface Seen {
  columns: string[];
  rows: number;
  /** Row by row, each as wide as `columns`. An empty cell is 0. */
  cells: Uint32Array;
}

/** A tab as the snapshot holds it. */
export interface SavedTab {
  title: string;
  columns: string[];
  rows: number;
  /** About how large the answer was, so the next look knows how to ask. */
  bytes: number;
  /** `Seen.cells`, four bytes for each, as base64. */
  cells: string;
}

export function seenIn({ columns, rows }: Table): Seen {
  const cells = new Uint32Array(rows.length * columns.length);
  let at = 0;
  for (const row of rows) {
    for (const cell of row) cells[at++] = hashOf(cell);
  }
  return { columns, rows: rows.length, cells };
}

/**
 * FNV-1a, which is fast. Two different texts get the same hash once in four
 * billion times, and then a change of that cell is missed.
 */
export function hashOf(text: string): number {
  if (text === "") return 0;
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) {
    const unit = text.charCodeAt(at);
    hash = Math.imul(hash ^ (unit & 0xff), 0x01000193);
    hash = Math.imul(hash ^ (unit >>> 8), 0x01000193);
  }
  return hash >>> 0 || 1;
}

/** More at once would be too many arguments. */
const BYTES_AT_ONCE = 0x8000;

export function toText(cells: Uint32Array): string {
  const bytes = new Uint8Array(
    cells.buffer,
    cells.byteOffset,
    cells.byteLength,
  );
  let text = "";
  for (let at = 0; at < bytes.length; at += BYTES_AT_ONCE) {
    text += String.fromCharCode(...bytes.subarray(at, at + BYTES_AT_ONCE));
  }
  return btoa(text);
}

export function fromText(text: string): Uint32Array {
  const bytes = Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
  return new Uint32Array(bytes.buffer);
}
