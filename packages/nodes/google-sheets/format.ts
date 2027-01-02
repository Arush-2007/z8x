import type { ResourceChange } from "@z8x/core/contracts";
import {
  type Connection,
  type NodeTools,
  PermanentError,
} from "@z8x/core/node-format";
import {
  eachGroup,
  noNames,
  noSuchTab,
  tablesOf,
} from "../shared/google-sheets/items";
import {
  GoogleRefusal,
  Spreadsheet,
} from "../shared/google-sheets/spreadsheet";
import { type Table, tableOf } from "../shared/google-sheets/table";
import { type GoogleTable, typeRequests } from "./column-types";
import {
  type ColourRule,
  type GoogleRule,
  readRule,
  writeRule,
} from "./google-rules";
import { markedIn, markRequests } from "./marks";
import { areSame, hasMark, markOf, rulesFor } from "./rules";
import { type Args, noRow, type Settings } from "./settings";

/**
 * Makes a tab look as the settings say. It changes only what is not so already, so
 * it may stand in a workflow that runs often.
 */
export const formatSheet = ({ items, connection, tools }: Args) =>
  eachGroup(
    items,
    ({ spreadsheetId, sheetId, headingRow }) =>
      `${spreadsheetId}:${sheetId}:${headingRow}`,
    // The settings hold no values of an item, so they are the same for each.
    async (group, settings) => {
      const changed = await format(settings, connection, tools);
      return {
        items: group.map((item) =>
          item.output({
            ...noRow,
            result: changed ? "formatted" : "already formatted",
          }),
        ),
        changed: changed ?? [],
      };
    },
  );

/** Returns the cells that hold another text now, or null if nothing had to change. */
async function format(
  settings: Settings,
  connection: Connection,
  { http, stepId, timeZone }: NodeTools,
): Promise<ResourceChange[] | null> {
  const { spreadsheetId, sheetId, headingRow } = settings;
  const { columnFormats, rowFormats } = settings;
  const spreadsheet = new Spreadsheet(spreadsheetId, http, connection);
  const mark = await markOf(stepId);
  const marked = markedIn(settings);
  const [tab, table] = await Promise.all([
    readTab(spreadsheet, sheetId),
    // Only the conditions of these have to be answered here and not by Google.
    marked.length > 0
      ? tablesOf([settings], connection, http).then((of) => of(settings))
      : readNames(spreadsheet, sheetId, headingRow),
  ]);
  if (!tab) throw noSuchTab();
  const { columns, firstRow } = table;
  const { rowCount } = tab;
  if (columns.length === 0 && columnFormats.length + rowFormats.length > 0) {
    throw noNames(headingRow);
  }

  const rules = ruleRequests(
    tab,
    rulesFor(settings, { sheetId, columns, firstRow }, mark),
    { sheetId, mark },
  );
  const types = await typeRequests(
    columnFormats,
    { sheetId, columns, firstRow, rowCount, tables: tab.tables },
    spreadsheet,
  );
  const marks = await markRequests(
    marked,
    { sheetId, rowCount, table, timeZone },
    spreadsheet,
  );
  const requests = [...rules, ...types, ...marks.requests];
  if (requests.length === 0) return null;
  const replies = await spreadsheet.change<{
    deleteConditionalFormatRule?: { rule?: GoogleRule };
  }>(requests);
  const removed = replies.flatMap(({ deleteConditionalFormatRule }) =>
    deleteConditionalFormatRule?.rule
      ? readRule(deleteConditionalFormatRule.rule)
      : [],
  );
  if (!removed.every((rule) => hasMark(rule, mark))) {
    throw new PermanentError(
      "Somebody, or another step, changed the rules of this tab at the same moment, and one of theirs may be gone. Look under “Conditional formatting” in Google Sheets",
    );
  }
  return marks.changed;
}

interface Tab {
  rowCount: number;
  /** In their order. */
  rules: ColourRule[];
  tables: GoogleTable[];
}

/** Null when there is no such tab. */
async function readTab(
  spreadsheet: Spreadsheet,
  sheetId: number,
): Promise<Tab | null> {
  const sheets = await spreadsheet.look<{
    properties?: {
      sheetId?: number;
      gridProperties?: { rowCount?: number };
    };
    conditionalFormats?: GoogleRule[];
    tables?: GoogleTable[];
  }>(
    "sheets(properties(sheetId,gridProperties.rowCount),conditionalFormats,tables(tableId,range,columnProperties))",
  );
  const tab = sheets.find(
    ({ properties }) => (properties?.sheetId ?? 0) === sheetId,
  );
  if (!tab) return null;
  const { properties, conditionalFormats = [], tables = [] } = tab;
  return {
    rowCount: properties?.gridProperties?.rowCount ?? 0,
    rules: conditionalFormats.map(readRule),
    tables,
  };
}

async function readNames(
  spreadsheet: Spreadsheet,
  sheetId: number,
  headingRow: number,
): Promise<Table> {
  const [names] = await spreadsheet
    .read([{ sheetId, startRowIndex: headingRow - 1, endRowIndex: headingRow }])
    .catch((error) => {
      // The tab is gone, and the other request says so.
      if (error instanceof GoogleRefusal && error.status === 400) return [];
      throw error;
    });
  return { ...tableOf(names?.values ?? []), firstRow: headingRow + 1 };
}

/**
 * Takes the old rules of this step out and puts the new ones in, or nothing when
 * they are the same. Google names a rule only by its place in the list, so it says
 * in its answer which ones it took out.
 */
function ruleRequests(
  { rules, rowCount }: Tab,
  wanted: ColourRule[],
  { sheetId, mark }: { sheetId: number; mark: string },
) {
  const isOurs = (rule: ColourRule) => hasMark(rule, mark);
  if (areSame(rules.filter(isOurs), wanted, rowCount)) return [];
  const ours = rules.flatMap((rule, place) => (isOurs(rule) ? place : []));
  // Above those of people and of other steps, unless somebody has moved ours.
  const at = ours[0] ?? 0;
  return [
    // From the last one, so that the others keep their places.
    ...ours.toReversed().map((index) => ({
      deleteConditionalFormatRule: { sheetId, index },
    })),
    ...wanted.map((rule, n) => ({
      addConditionalFormatRule: { index: at + n, rule: writeRule(rule) },
    })),
  ];
}
