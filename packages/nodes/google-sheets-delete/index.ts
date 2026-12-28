import { limits } from "@z8x/core/limits";
import {
  BusyError,
  defineNode,
  type InputItem,
  NoAnswerError,
  NodeError,
  PermanentError,
  shown,
  TemporaryError,
  z,
} from "@z8x/core/node-format";
import { connection } from "../shared/google-sheets/connection";
import { hashOf } from "../shared/google-sheets/hash";
import {
  eachGroup,
  eachItem,
  type Tab,
  tablesOf,
  type Written,
} from "../shared/google-sheets/items";
import { rowGone } from "../shared/google-sheets/places";
import { readTable } from "../shared/google-sheets/read-table";
import { rowsThatFit } from "../shared/google-sheets/rows";
import {
  conditions,
  inConditions,
  maybeRowFields,
  noRow,
  reportMissing,
  tabSettings,
} from "../shared/google-sheets/settings";
import { Spreadsheet } from "../shared/google-sheets/spreadsheet";
import {
  asRecord,
  FIRST_ROW,
  isBlank,
  type Table,
} from "../shared/google-sheets/table";

const input = z
  .object({
    ...tabSettings,
    conditions: conditions.min(1, "Add a condition that says which row").meta(
      shown({
        title: "Delete the row where…",
        description:
          "A row must fit all of them. Use something that no other row has, such as an order number.",
        field: { kind: "row-match" },
      }),
    ),
    ifSeveral: z
      .enum(["fail", "all"], "Choose what to do when several rows fit")
      .default("fail")
      .meta(
        shown({
          title: "When several rows fit",
          description: "Fail: the step deletes nothing, and says which fit.",
          field: {
            kind: "choice",
            names: { fail: "Fail", all: "Delete all of them" },
          },
        }),
      ),
    closeGap: z
      .boolean()
      .default(false)
      .meta(
        shown({
          title: "Close the gap",
          description:
            "For a tab with an empty row between its groups. When a whole group is gone, one of the two empty rows around it goes too.",
          field: { kind: "yes-no" },
        }),
      ),
  })
  .superRefine(({ seen, conditions }, problems) =>
    reportMissing(seen, inConditions(conditions), problems),
  )
  .describe(
    "Deletes a row for good, and the rows below it move up. Continues by Deleted once for each row, or by Not found when no row fits. The first row of the tab must name the columns.",
  );
const output = z.object(maybeRowFields);
type Input = z.infer<typeof input>;
type Output = z.infer<typeof output>;
type Item = InputItem<Input, Output>;

/** Deletes the rows that fit. Those of a spreadsheet go in one request. */
export default defineNode({
  type: "google-sheets-delete",
  version: 1,
  name: "Delete Row",
  description: "Deletes a row of a Google Sheets tab",
  icon: "google-sheets.svg",
  connection,
  readTable,
  input,
  output,
  dashboard: {
    about: "Sheet",
    lines: [
      {
        label: "Not found",
        text: "No matching row in {setting.seen.tab}",
        when: { branch: "not-found" },
        isQuiet: true,
      },
      {
        label: "Not found",
        text: "No matching row",
        when: { branch: "not-found" },
        isQuiet: true,
      },
      {
        label: "Deleted",
        text: "{items|row|rows} deleted from {setting.seen.tab}",
      },
      { label: "Deleted", text: "{items|row|rows} deleted" },
    ],
    content: {
      kind: "rows",
      field: "row",
      one: "row",
      many: "rows",
      title: "{items|row|rows} deleted",
      when: { branch: "deleted" },
    },
    numbers: [
      {
        count: "items",
        one: "row deleted",
        many: "rows deleted",
        short: "deleted",
        isMain: true,
        when: { branch: "deleted" },
      },
      {
        count: "done",
        one: "row not found",
        many: "rows not found",
        short: "not found",
        when: { branch: "not-found" },
      },
    ],
  },
  sideEffect: "write",
  // The second time, a row that is gone is not found, and nothing is deleted.
  ifUnsure: "resend",
  // The whole tab is read once for each group.
  atOnce: 100,
  items: "many",
  branches: ["deleted", "not-found"],
  branchNames: () => ({ deleted: "Deleted", "not-found": "Not found" }),
  run: ({ items, connection, tools }) =>
    eachGroup(
      items,
      ({ spreadsheetId }) => spreadsheetId,
      (group, { spreadsheetId }) =>
        deleteRows(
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
    ),
});

/** What goes from one tab. The places are those in `table.rows`. */
interface Deleting {
  tab: Tab;
  table: Table;
  /** The rows that fit, and the items that want them gone. */
  rows: Map<number, Item[]>;
  /** Empty rows that would be left double. */
  gaps: number[];
}

async function deleteRows(
  spreadsheet: Spreadsheet,
  read: () => Promise<(tab: Tab) => Table>,
  items: Item[],
  timeZone: string,
): Promise<Written<Output>> {
  const tableOf = await read();
  const tabs = new Map<number, Deleting & { closeGap: boolean }>();
  const others = eachItem(items, (item) => {
    const { input } = item;
    const table = tableOf(input);
    const found = rowsThatFit(table, input.conditions, timeZone);
    if (found.length === 0) {
      return [item.output(noRow, { branch: "not-found" })];
    }
    if (found.length > 1 && input.ifSeveral === "fail") {
      const numbers = found.slice(0, 5).map((index) => index + FIRST_ROW);
      throw new PermanentError(
        `${found.length} rows fit, such as ${numbers.join(", ")}, so nothing was deleted. Add a condition, or choose to delete all of them`,
      );
    }
    const tab = tabs.get(input.sheetId) ?? {
      tab: input,
      table,
      rows: new Map(),
      gaps: [],
      closeGap: false,
    };
    tabs.set(input.sheetId, tab);
    tab.closeGap ||= input.closeGap;
    for (const index of found) {
      tab.rows.set(index, [...(tab.rows.get(index) ?? []), item]);
    }
    return [];
  });
  if (tabs.size === 0) return { items: others, changed: [] };
  for (const tab of tabs.values()) {
    if (tab.closeGap)
      tab.gaps = gapsAround(tab.table, new Set(tab.rows.keys()));
  }

  const lost = await spreadsheet
    .deleteRows(
      [...tabs.values()].map(({ tab, table, rows, gaps }) => ({
        sheetId: tab.sheetId,
        rows: [...rows.keys(), ...gaps].map((index) => index + FIRST_ROW - 1),
        isAll: rows.size + gaps.length === table.rows.length,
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
  if (lost && moved.size > 0) throw lost;

  const result: Written<Output> = { items: others, changed: [] };
  for (const { tab, table, rows } of tabs.values()) {
    for (const [index, wanted] of [...rows].sort(([a], [b]) => a - b)) {
      const cells = table.rows[index] ?? [];
      const rowNumber = index + FIRST_ROW;
      for (const item of wanted) {
        result.items.push(
          moved.has(tab.sheetId)
            ? item.fail(
                new PermanentError(
                  `Rows seem to have moved at the moment this step deleted row ${rowNumber}, so that may have been another row. Look at the version history in Google Sheets, where a deleted row can be brought back`,
                ),
              )
            : item.output(
                { rowNumber, row: asRecord(table.columns, cells) },
                { branch: "deleted" },
              ),
        );
      }
      if (moved.has(tab.sheetId)) continue;
      result.changed.push(
        rowGone(spreadsheet.id, tab.sheetId, cells.map(hashOf)),
      );
    }
  }
  return result;
}

/**
 * Finds the empty rows that would stand beside another one, or below the names,
 * once the rows between them are gone.
 */
function gapsAround({ rows }: Table, wanted: ReadonlySet<number>): number[] {
  const isEmpty = (index: number) => isBlank(rows[index] ?? []);
  const gone = new Set(wanted);
  for (const index of [...wanted].sort((a, b) => a - b)) {
    // Once for each block, from its last row.
    if (wanted.has(index + 1)) continue;
    const below = index + 1;
    let above = index;
    while (gone.has(above)) above--;
    if (above !== -1 && !isEmpty(above)) continue;
    if (below < rows.length) {
      if (isEmpty(below)) gone.add(below);
      // Below the last group, nothing has to be kept apart.
    } else if (above !== -1) gone.add(above);
  }
  return [...gone].filter((index) => !wanted.has(index));
}

/**
 * Finds the tabs where the wrong rows may be gone. Google deletes at a place and
 * not a row, so rows can move between the reading and the deleting. Then one that
 * should be gone is still there.
 */
async function movedMeanwhile(
  tabs: Deleting[],
  read: () => Promise<(tab: Tab) => Table>,
): Promise<Set<number>> {
  const after = await afterWaiting(async () => {
    const tableOf = await read();
    return tabs.map(({ tab }) => tableOf(tab).rows);
  });
  return new Set(
    tabs.flatMap(({ tab, table, rows }, n) => {
      const before = countOf(table.rows);
      const wanted = countOf(
        [...rows.keys()].map((at) => table.rows[at] ?? []),
      );
      const now = countOf(after?.[n] ?? []);
      const isStillThere = [...wanted].some(
        ([row, times]) => (now.get(row) ?? 0) > (before.get(row) ?? 0) - times,
      );
      // When nobody can tell, a person has to look.
      return !after || isStillThere ? [tab.sheetId] : [];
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
