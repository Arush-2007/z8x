import { columnsOf } from "@z8x/core/columns";
import type { FoundTable } from "@z8x/core/contracts";
import {
  type Connection,
  type NodeTools,
  PermanentError,
} from "@z8x/core/node-format";
import { tabSettings } from "./settings";
import { GoogleRefusal, Spreadsheet } from "./spreadsheet";

/** The tabs of a spreadsheet, and the columns of one, as the steps find them. */
export async function readTable({
  file,
  tab,
  connection,
  tools,
}: {
  file: string;
  tab: string | null;
  connection: Connection;
  tools: Pick<NodeTools, "http">;
}): Promise<FoundTable> {
  // They come from a browser, and stand in the address that is asked.
  const id = tabSettings.spreadsheetId.safeParse(file);
  const sheetId = tabSettings.sheetId.nullable().safeParse(tab);
  if (!id.success || !sheetId.success) {
    throw new PermanentError("Choose the spreadsheet again.");
  }
  const spreadsheet = new Spreadsheet(id.data, tools.http, connection);
  const columnsIn = async (sheetId: number) => {
    const [names] = await spreadsheet.read([
      { sheetId, startRowIndex: 0, endRowIndex: 1 },
    ]);
    return columnsOf(names?.values[0] ?? []);
  };
  try {
    const wanted = sheetId.data;
    // Both at once, because a person waits.
    const [{ name, tabs }, early] = await Promise.all([
      spreadsheet.about(),
      wanted === null
        ? undefined
        : columnsIn(wanted).catch((error) => {
            // The tab is gone, and `tabs` says so.
            if (error instanceof GoogleRefusal && error.status === 400) return;
            throw error;
          }),
    ]);
    const found =
      wanted === null && tabs.length === 1
        ? tabs[0]
        : tabs.find((tab) => tab.id === String(wanted));
    return {
      name,
      tabs,
      tab: found
        ? {
            ...found,
            columns: early ?? (await columnsIn(Number(found.id))),
          }
        : null,
    };
  } catch (error) {
    if (
      error instanceof GoogleRefusal &&
      (error.status === 403 || error.status === 404)
    ) {
      throw new PermanentError(
        "This account cannot open the spreadsheet. It may be deleted, or not chosen with this account yet. Choose it again.",
      );
    }
    throw error;
  }
}
