/** `A` for 0, and `AA` for 26. */
export function letterOf(column: number): string {
  const rest = Math.floor(column / 26);
  const last = String.fromCharCode(65 + (column % 26));
  return rest === 0 ? last : letterOf(rest - 1) + last;
}

/**
 * The names of a table's columns, from its first row. The steps and the settings
 * panel both use this, so a column has the same name everywhere.
 *
 * One without a name gets its letter, and a name that stands there twice gets a
 * number, so that every column can be reached. What is to the right of the last
 * name does not belong to the table.
 */
export function columnsOf(firstRow: readonly unknown[]): string[] {
  const names = firstRow.map((name) => String(name ?? "").trim());
  const width = names.findLastIndex((name) => name !== "") + 1;
  const used = new Set<string>();
  return names.slice(0, width).map((written, index) => {
    const name = written || `Column ${letterOf(index)}`;
    let unique = name;
    for (let n = 2; used.has(unique); n++) unique = `${name} (${n})`;
    used.add(unique);
    return unique;
  });
}

/**
 * Finds a column by its name, or gives -1. Spaces around it and capitals do not
 * matter.
 */
export function findColumn(columns: readonly string[], name: string): number {
  const exact = columns.indexOf(name);
  if (exact !== -1) return exact;
  const plain = (text: string) => text.trim().toLowerCase();
  return columns.findIndex((column) => plain(column) === plain(name));
}

/** What a person reads about a column that a step names, and the table does not. */
export const notFound = (name: string, headingRow: number) =>
  `Column “${name}” not found in row ${headingRow}`;

/**
 * The columns that seem renamed, by their old names. Empty when every other column
 * does not still stand where it was, so that a value never goes to a column that
 * was moved or added. One that took the place of another looks the same, so a
 * person has to say which it is.
 */
export function renamesBetween(
  before: readonly string[],
  now: readonly string[],
): Map<string, string> {
  const kept = before.filter((name) => now.includes(name));
  const isSure =
    kept.length > 0 &&
    now.length >= before.length &&
    kept.every((name) => before.indexOf(name) === now.indexOf(name));
  if (!isSure) return new Map();
  return new Map(
    before.flatMap((name, index) => {
      const is = now[index];
      return is === undefined || is === name ? [] : [[name, is] as const];
    }),
  );
}

/**
 * The parts of a formula in which the names of columns stand in square brackets,
 * such as `[TOTAL AMOUNT] <= 0`. A name inside quotation marks is a text.
 */
export const formulaParts = (
  formula: string,
): { text: string; column?: string }[] =>
  [...formula.matchAll(/"[^"]*"?|\[([^\]]*)\]|[^"[]+|\[/g)].map(
    ([text, column]) => (column === undefined ? { text } : { text, column }),
  );

/** The names of the columns in such a formula. */
export const columnsInFormula = (formula: string): string[] =>
  formulaParts(formula).flatMap(({ column }) => column ?? []);
