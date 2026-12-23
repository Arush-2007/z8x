import { columnsOf } from "@z8x/core/columns";
import { askGoogle } from "./ask";

const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";

export interface Tab {
  /** Google's number for it, as text. It stays when the tab is renamed. */
  id: string;
  name: string;
}

export interface SpreadsheetTabs {
  name: string;
  tabs: Tab[];
}

/** The tabs of a spreadsheet, without those that hold only a chart. */
export async function readTabs(
  token: string,
  spreadsheetId: string,
): Promise<SpreadsheetTabs> {
  const fields = "properties.title,sheets.properties(sheetId,title,sheetType)";
  const { properties, sheets = [] } = await askGoogle<{
    properties?: { title?: string };
    sheets?: {
      properties?: { sheetId?: number; title?: string; sheetType?: string };
    }[];
  }>(
    token,
    `${SHEETS}/${encodeURIComponent(spreadsheetId)}?${new URLSearchParams({ fields })}`,
  );
  return {
    name: properties?.title ?? "",
    tabs: sheets.flatMap(({ properties: tab = {} }) =>
      (tab.sheetType ?? "GRID") === "GRID"
        ? [{ id: String(tab.sheetId ?? 0), name: tab.title ?? "" }]
        : [],
    ),
  };
}

/** The names of the columns, as the steps will find them. */
export async function readColumns(
  token: string,
  spreadsheetId: string,
  tab: Tab,
): Promise<string[]> {
  const range = `'${tab.name.replaceAll("'", "''")}'!1:1`;
  const { values = [] } = await askGoogle<{ values?: unknown[][] }>(
    token,
    `${SHEETS}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
  );
  return columnsOf(values[0] ?? []);
}
