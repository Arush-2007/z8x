import { readSpreadsheet, readSpreadsheetPart } from "@z8x/adapters/postgres";
import { monthName } from "@z8x/core/dates";
import { requireWorkspace } from "../../../../../../auth/workspace";
import { database } from "../../../../../../database";

const EXCEL =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Downloads a finished spreadsheet, one part after another. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/workflows/spreadsheets/[spreadsheetId]/file">,
): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const { spreadsheetId } = await params;
  const asked = await readSpreadsheet(database(), workspace.id, spreadsheetId);
  if (asked?.state !== "made") {
    return new Response("This spreadsheet is not there any more", {
      status: 404,
    });
  }
  let place = 0;
  const parts = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const part = await readSpreadsheetPart(
        database(),
        workspace.id,
        spreadsheetId,
        place++,
      );
      if (part) controller.enqueue(part);
      else controller.close();
    },
  });
  const name = `${asked.workflowName} - ${monthName(asked.month)}.xlsx`;
  return new Response(parts, {
    headers: {
      "content-type": EXCEL,
      "content-disposition": attachment(name),
      "cache-control": "private, no-store",
    },
  });
}

/** A file name may not hold some signs, and a header only plain letters. */
function attachment(name: string): string {
  const allowed = name.replace(/[\p{Cc}\s/\\:*?"<>|]+/gu, " ").toWellFormed();
  const plain = allowed.replace(/[^\x20-\x7e]/g, "_");
  const full = encodeURIComponent(allowed).replace(
    /['()*]/g,
    (sign) => `%${sign.charCodeAt(0).toString(16)}`,
  );
  return `attachment; filename="${plain}"; filename*=UTF-8''${full}`;
}
