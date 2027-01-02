import { findColumn } from "@z8x/core/columns";
import type { Json, JsonObject } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import {
  type CheckResult,
  defineNode,
  PermanentError,
  shown,
  z,
} from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import {
  cellChange,
  resourceOf,
  rowGone,
} from "../shared/google-sheets/places";
import { readTable } from "../shared/google-sheets/read-table";
import { readTabs } from "../shared/google-sheets/read-tabs";
import {
  reportMissing,
  rowFields,
  tabSettings,
} from "../shared/google-sheets/settings";
import { Spreadsheet } from "../shared/google-sheets/spreadsheet";
import {
  asRecord,
  lacksNames,
  type Table,
  tableOf,
} from "../shared/google-sheets/table";
import { changesBetween, type RowChange } from "./changes";
import { fromText, type SavedTab, type Seen, seenIn, toText } from "./seen";

const input = z
  .object({
    ...tabSettings,
    on: z
      .enum(
        ["added-or-changed", "added", "changed", "deleted", "any"],
        "Choose when to start",
      )
      .default("added-or-changed")
      .meta(
        shown({
          title: "Start when a row is",
          description:
            "For a deleted row, only its number is known, and not what was in it. A row whose cells are all emptied counts as deleted.",
          field: {
            kind: "choice",
            names: {
              "added-or-changed": "Added or changed",
              added: "Added",
              changed: "Changed",
              deleted: "Deleted",
              any: "Added, changed or deleted",
            },
          },
        }),
      ),
    columns: z
      .array(
        z
          .string("Choose a column")
          .trim()
          .min(1, "Choose a column")
          .meta(shown({ title: "Column", field: { kind: "sheet-column" } })),
        "List the columns by name",
      )
      .default([])
      .meta(
        shown({
          title: "Only changes in these columns",
          description:
            "Leave it empty for every column. Use it when the workflow writes to this tab itself, or when a formula changes often.",
          field: {
            kind: "list",
            itemName: "column",
            placeholder: "Every column",
            showWhen: {
              setting: "on",
              values: ["added-or-changed", "changed", "any"],
            },
          },
        }),
      ),
  })
  .superRefine(({ seen, headingRow, on, columns }, problems) => {
    if (on === "added" || on === "deleted") return;
    const named = columns.map((name, index) => ({
      name,
      path: ["columns", index],
    }));
    reportMissing({ seen, headingRow }, named, problems);
  })
  .describe(
    "Looks at the tab every few minutes, and starts with every row that is new, changed or deleted since, as you choose. Rows that are there now do not start the workflow. The heading row of the tab must name the columns.",
  );
const output = z.object({
  ...rowFields,
  /** For a deleted row, `rowNumber` is where it stood, and its cells are empty. */
  change: z
    .enum(["added", "changed", "deleted"])
    .meta(shown({ title: "What happened" })),
  /** Only for a row that was changed. */
  changedColumns: z.array(z.string()).meta(shown({ title: "Changed columns" })),
});

type Watcher = { id: string; input: z.infer<typeof input> };
type Found = CheckResult<z.infer<typeof output>>["found"];

/** Starts a workflow for rows that were added, changed or deleted in Google Sheets. */
export default defineNode({
  type: "google-sheets-trigger",
  // What was last seen is kept for each version of this node. So a new version
  // begins again with a first look, and misses what changed in between. A change
  // of `SavedTab` that old snapshots do not fit needs a new version all the same.
  version: 1,
  name: "Google Sheets Trigger",
  description: "Runs the flow when a row is added, changed or deleted",
  icon: "google-sheets.svg",
  connection,
  readTable,
  input,
  output,
  dashboard: {
    about: "Sheet",
    lines: [
      {
        label: "Added",
        text: "Row {rowNumber} added to {setting.seen.tab}",
        when: { kept: "change", is: "added" },
      },
      {
        label: "Deleted",
        text: "Row {rowNumber} deleted from {setting.seen.tab}",
        when: { kept: "change", is: "deleted" },
      },
      {
        label: "Changed",
        text: "Row {rowNumber} changed in {setting.seen.tab}: {changedColumns}",
      },
      { label: "Changed", text: "Row {rowNumber} changed" },
    ],
    content: {
      kind: "rows",
      field: "row",
      one: "row",
      many: "rows",
      title: "{items|row|rows} {change}",
      marked: { field: "changedColumns" },
    },
    output: { rowNumber: "value", change: "value", changedColumns: "value" },
    numbers: [
      {
        count: "items",
        one: "row added",
        many: "rows added",
        short: "added",
        when: { kept: "change", is: "added" },
      },
      {
        count: "items",
        one: "row changed",
        many: "rows changed",
        short: "changed",
        when: { kept: "change", is: "changed" },
      },
      {
        count: "items",
        one: "row deleted",
        many: "rows deleted",
        short: "deleted",
        when: { kept: "change", is: "deleted" },
      },
    ],
  },
  items: "many",
  start: {
    kind: "check",
    resource: ({ spreadsheetId }) => resourceOf(spreadsheetId),
    async check({ watchers, snapshot, connection, tools }) {
      const [first] = watchers;
      if (!first) return { snapshot, found: [] };
      const { spreadsheetId } = first.input;
      const last = savedTabs(snapshot);
      const watched = Map.groupBy(watchers, ({ input }) => placeOf(input));

      // Tabs that are watched already come first, so one that is too much cannot
      // stop the triggers on the others.
      const places = [...watched]
        .flatMap(([place, [one]]) => (one ? [{ place, ...one.input }] : []))
        .sort(
          (a, b) =>
            Number(last.has(b.place)) - Number(last.has(a.place)) ||
            a.sheetId - b.sheetId ||
            a.headingRow - b.headingRow,
        );
      const reading = await readTabs(
        new Spreadsheet(spreadsheetId, tools.http, connection),
        [...Map.groupBy(places, ({ sheetId }) => sheetId)].map(
          ([sheetId, [one]]) => {
            const known = one && last.get(one.place);
            return {
              sheetId,
              known: known && {
                rows: known.rows + one.headingRow,
                bytes: known.bytes,
              },
            };
          },
        ),
      );

      const tabs = new Map<string, SavedTab>();
      const found: Found = [];
      const problems: string[] = [];
      let cells = 0;
      let isAnyRead = false;
      for (const { place, sheetId, headingRow } of places) {
        const before = last.get(place);
        const read = reading.tabs.get(sheetId);
        const name = read?.title || before?.title;
        const tab = name
          ? `The tab “${name}”`
          : `The tab with number ${sheetId}`;
        if (reading.missing.includes(sheetId)) {
          problems.push(`${tab} no longer exists. Choose another one.`);
          // For its name, and for when somebody brings it back.
          if (before) tabs.set(place, before);
          continue;
        }
        const table = read && tableOf(read.values, headingRow);
        const size = table ? table.rows.length * table.columns.length : 0;
        if (!table || cells + size > limits.watchedCellsPerSpreadsheet) {
          problems.push(tooMuch(tab, size, places.length));
          // For when it fits again.
          if (before) tabs.set(place, before);
          continue;
        }
        isAnyRead = true;
        if (lacksNames(read.values, table)) {
          problems.push(
            `${tab} must name the columns in row ${headingRow}, its heading row.`,
          );
        }
        if (table.columns.length === 0 && before) {
          // Somebody is writing it anew. What was there still tells what is new.
          tabs.set(place, before);
          continue;
        }
        cells += size;
        const now = seenIn(table);
        tabs.set(place, {
          title: read.title,
          columns: table.columns,
          rows: now.rows,
          bytes: read.bytes,
          cells: toText(now.cells),
        });
        const was = before && { ...before, cells: fromText(before.cells) };
        const changes = was
          ? changesBetween(was, now)
          : { changed: [], deleted: [] };
        for (const watcher of watched.get(place) ?? []) {
          found.push(
            ...eventsFor(watcher, table, changes.changed),
            ...(was && ["deleted", "any"].includes(watcher.input.on)
              ? changes.deleted.map((index) =>
                  deletion(watcher, table, was, index),
                )
              : []),
          );
          for (const name of watcher.input.columns) {
            if (findColumn(table.columns, name) !== -1) continue;
            problems.push(`${tab} has no column “${name}”.`);
          }
        }
      }
      const problem = [...new Set(problems)].join(" ");
      // Then the look failed, and the next ones may wait longer.
      if (!isAnyRead) throw new PermanentError(problem);
      return {
        snapshot: {
          tabs: Object.fromEntries(tabs),
          reads: READS,
        } as unknown as JsonObject,
        found,
        problem: problem || undefined,
      };
    },
  },
});

/**
 * What a snapshot calls a tab. Two triggers can look for the names in different
 * rows. Most tabs have them in row 1, and only their number.
 */
const placeOf = ({ sheetId, headingRow }: Watcher["input"]) =>
  headingRow === 1 ? String(sheetId) : `${sheetId}:${headingRow}`;

/**
 * How the cells of a snapshot were read. One from another way of reading would
 * make nearly every row look changed, so the next look is a first one again.
 */
const READS = "plain-numbers";

function savedTabs(snapshot: Json): Map<string, SavedTab> {
  const { tabs = {}, reads } = (snapshot ?? {}) as unknown as {
    tabs?: Record<string, SavedTab>;
    reads?: string;
  };
  if (reads !== READS) return new Map();
  return new Map(Object.entries(tabs));
}

function tooMuch(tab: string, size: number, tabs: number): string {
  const most = limits.watchedCellsPerSpreadsheet.toLocaleString("en");
  if (size === 0) return `${tab} holds too much text to watch.`;
  const together = tabs > 1 ? " in all watched tabs of a spreadsheet" : "";
  return `${tab} has ${size.toLocaleString("en")} cells, and a trigger can watch at most ${most}${together}. Move old rows to another tab.`;
}

/** What a trigger starts with for a row that is gone. */
function deletion(
  { id, input: { spreadsheetId, sheetId } }: Watcher,
  { columns, firstRow }: Table,
  before: Seen,
  index: number,
): Found[number] {
  const rowNumber = index + firstRow;
  const width = before.columns.length;
  const cells = [...before.cells.slice(index * width, (index + 1) * width)];
  return {
    watcherId: id,
    key: JSON.stringify([sheetId, rowNumber, "deleted", cells]),
    items: [
      {
        rowNumber,
        row: asRecord(columns, []),
        change: "deleted",
        changedColumns: [],
      },
    ],
    changes: [rowGone(spreadsheetId, sheetId, cells)],
  };
}

/** What one trigger starts with. */
function eventsFor(
  { id, input: { on, columns: only, spreadsheetId, sheetId } }: Watcher,
  { columns, rows, firstRow }: Table,
  changes: RowChange[],
): Found {
  const watched =
    on === "added" || only.length === 0
      ? null
      : new Set(only.map((name) => findColumn(columns, name)));
  return changes.flatMap(({ index, columns: changed }) => {
    const change = changed === null ? "added" : "changed";
    if (!["added-or-changed", "any", change].includes(on)) return [];
    const matter = changed?.filter((column) => !watched || watched.has(column));
    if (matter?.length === 0) return [];

    const cells = rows[index] ?? [];
    const rowNumber = index + firstRow;
    const cellsThatMatter =
      matter ?? [...cells.keys()].filter((column) => cells[column] !== "");
    return {
      watcherId: id,
      key: JSON.stringify([
        sheetId,
        rowNumber,
        cellsThatMatter.map((column) => [column, cells[column] ?? ""]),
      ]),
      items: [
        {
          rowNumber,
          row: asRecord(columns, cells),
          change,
          changedColumns: (matter ?? []).map((column) => columns[column] ?? ""),
        },
      ],
      changes: cellsThatMatter.map((column) =>
        cellChange(
          spreadsheetId,
          sheetId,
          rowNumber,
          column,
          cells[column] ?? "",
        ),
      ),
    };
  });
}
