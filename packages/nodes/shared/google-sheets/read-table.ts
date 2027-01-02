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
  headingRow,
  connection,
  tools,
}: {
  file: string;
  tab: string | null;
  headingRow: number;
  connection: Connection;
  tools: Pick<NodeTools, "http">;
}): Promise<FoundTable> {
  // They come from a browser, and stand in the address that is asked.
  const id = tabSettings.spreadsheetId.safeParse(file);
  const sheetId = tabSettings.sheetId.nullable().safeParse(tab);
  if (!id.success || !sheetId.success) {
    throw new PermanentError("Choose the spreadsheet again.");
  }
  const row = tabSettings.headingRow.safeParse(headingRow);
  if (!row.success) {
    throw new PermanentError(`${row.error.issues[0]?.message}.`);
  }
  const spreadsheet = new Spreadsheet(id.data, tools.http, connection);
  const columnsIn = async (sheetId: number) => {
    const [names] = await spreadsheet.read([
      { sheetId, startRowIndex: row.data - 1, endRowIndex: row.data },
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
        : // The tab may be gone, and `tabs` says so.
          columnsIn(wanted).catch(ifNoPlace(undefined)),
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
            // A short tab may end above the heading row.
            columns:
              early ?? (await columnsIn(Number(found.id)).catch(ifNoPlace([]))),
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

/** Google refuses to read what a spreadsheet does not have. */
const ifNoPlace =
  <Answer>(answer: Answer) =>
  (error: unknown): Answer => {
    if (error instanceof GoogleRefusal && error.status === 400) return answer;
    throw error;
  };
