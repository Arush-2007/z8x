import {
  type Connection,
  type FailedItem,
  NodeError,
  type NodeTools,
  type OutputItem,
  PermanentError,
} from "@z8x/core/node-format";
import {
  eachItem,
  orError,
  type Tab,
  tablesOf,
  type Written,
} from "../shared/google-sheets/items";
import { type Conditions, rowsThatFit } from "../shared/google-sheets/rows";
import { Spreadsheet } from "../shared/google-sheets/spreadsheet";
import { asRecord, type Table } from "../shared/google-sheets/table";
import { asShown } from "./place";
import { valuesOf } from "./row";
import { addsAlways, type Item, type Output, plain } from "./settings";
import { update } from "./update";

/** A row to add, and the later items of the step that mean the same one. */
interface NewRow {
  item: Item;
  others: Item[];
}

/**
 * Adds only the rows that are not there yet. One is there when a row of the tab,
 * or of an earlier item, has the same value in the column to compare.
 */
export async function addUnlessThere(
  tab: Tab,
  items: Item[],
  connection: Connection,
  { http, timeZone }: NodeTools,
  add: (rows: Item[], read?: Table) => Promise<Written<Output>>,
): Promise<Written<Output>> {
  const read = () => tablesOf([tab], connection, http);
  const tableOf = await read();
  const table = tableOf(tab);
  const { columns } = table;
  /** What is there, and below it what this step adds. */
  const rows = [...table.rows];
  const newRows: NewRow[] = [];
  const toUpdate: Item[] = [];

  const done = eachItem(items, (item): OutputItem<Output>[] => {
    const { input } = item;
    // Before looking for the row, so a wrong name is always reported.
    const cells = valuesOf(columns, input.values).map(asShown);
    const value = valueIn(input.values, input.matchBy);
    const found =
      addsAlways(input) || value === ""
        ? []
        : rowsThatFit(
            { ...table, rows },
            [isSameAs(input.matchBy, value)],
            timeZone,
          );
    const [first] = found;
    if (first === undefined) {
      rows.push(cells);
      newRows.push({ item, others: [] });
      return [];
    }
    const which = `“${value}” in “${input.matchBy}”`;
    if (input.ifThere === "stop") {
      throw new PermanentError(
        `A row with ${which} is already there, so no row was added`,
      );
    }
    if (input.ifThere === "update" && found.length > 1) {
      const numbers = found.slice(0, 5).map((index) => index + table.firstRow);
      throw new PermanentError(
        `${found.length} rows have ${which}, such as ${numbers.join(", ")}, so nothing was changed. Keep only one of them, or compare another column`,
      );
    }
    const same = newRows[first - table.rows.length];
    if (same) {
      same.others.push(item);
      return [];
    }
    if (input.ifThere === "update") {
      const changed = asUpdate(item, value);
      if (Object.keys(changed.input.values).length > 0) {
        toUpdate.push(changed);
        return [];
      }
    }
    return [
      isThere(item, {
        rowNumber: first + table.firstRow,
        row: asRecord(columns, table.rows[first] ?? []),
      }),
    ];
  });

  let hasRead = false;
  const parts = [{ items: done, changed: [] as Written<Output>["changed"] }];
  if (toUpdate.length > 0) {
    const again = () => {
      if (hasRead) return read();
      hasRead = true;
      return Promise.resolve(tableOf);
    };
    const spreadsheet = new Spreadsheet(tab.spreadsheetId, http, connection);
    parts.push(
      await orFailed(toUpdate, update(spreadsheet, again, toUpdate, timeZone)),
    );
  }
  if (newRows.length > 0) {
    const merged = newRows.map(withOthers);
    // What the updates changed would look like rows that somebody moved.
    const written = add(merged, hasRead ? undefined : table);
    const added = await orFailed(merged, written);
    parts.push({ ...added, items: added.items.flatMap(alsoFor(newRows)) });
  }
  return {
    items: parts.flatMap(({ items }) => items),
    changed: parts.flatMap(({ changed }) => changed),
  };
}

/** What a step writes into a column, without spaces around it. */
const valueIn = (values: Record<string, string>, column: string) =>
  Object.entries(values)
    .findLast(([name]) => plain(name) === plain(column))?.[1]
    .trim() ?? "";

/** The same question as “Equals” with “Compare as number” and “Ignore case”. */
const isSameAs = (column: string, value: string): Conditions[number] => ({
  column,
  operator: "equals",
  compareTo: value,
  ignoreCase: true,
  asNumbers: true,
  ignoreCharacters: "",
});

/** The item as Update row takes it. It writes no empty value, and not the one it compares. */
function asUpdate(item: Item, value: string): Item {
  const { input } = item;
  return {
    ...item,
    input: {
      ...input,
      values: Object.fromEntries(
        Object.entries(input.values).filter(
          ([name, value]) =>
            value.trim() !== "" && plain(name) !== plain(input.matchBy),
        ),
      ),
      updateConditions: [isSameAs(input.matchBy, value)],
      ifSeveralToUpdate: "stop",
    },
    output: (data) => item.output(data, { branch: "there" }),
  };
}

const isThere = (item: Item, row: Pick<Output, "row" | "rowNumber">) =>
  item.output({ ...row, result: "already there" }, { branch: "there" });

/** The new row, with what the later items that update it write into it. */
function withOthers({ item, others }: NewRow): Item {
  const values = new Map(Object.entries(item.input.values));
  for (const { input } of others) {
    if (input.ifThere !== "update") continue;
    for (const [name, value] of Object.entries(input.values)) {
      if (value.trim() === "" || plain(name) === plain(input.matchBy)) continue;
      for (const known of values.keys()) {
        if (plain(known) === plain(name)) values.delete(known);
      }
      values.set(name, value);
    }
  }
  return {
    ...item,
    input: { ...item.input, values: Object.fromEntries(values) },
  };
}

/** Says of each new row what it means for the later items of the same row. */
function alsoFor(newRows: NewRow[]) {
  const waiting = new Map(
    newRows.map(({ item, others }) => [placeOf(item), others]),
  );
  return (
    one: OutputItem<Output> | FailedItem,
  ): (OutputItem<Output> | FailedItem)[] => {
    const [place = -1] = one.from;
    const others = waiting.get(place) ?? [];
    // An item can add several rows. The first one speaks for all.
    waiting.delete(place);
    return [
      one,
      ...others.map((item) =>
        "error" in one ? item.fail(one.error) : isThere(item, one.data),
      ),
    ];
  };
}

/** Where an item stands in the list of the step. */
const placeOf = (item: Item) => item.fail(new PermanentError("")).from[0] ?? -1;

/** A part that fails says so for its own items. The other one may be written. */
async function orFailed(
  items: Item[],
  work: Promise<Written<Output>>,
): Promise<Written<Output>> {
  const result = await orError(work);
  return result instanceof NodeError
    ? { items: items.map((item) => item.fail(result)), changed: [] }
    : result;
}
