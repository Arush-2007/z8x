import { readSpreadsheet } from "@z8x/adapters/postgres";
import { requireWorkspace } from "../../../../../auth/workspace";
import { database } from "../../../../../database";

/** How far the worker is with a spreadsheet. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/workflows/spreadsheets/[spreadsheetId]">,
): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const { spreadsheetId } = await params;
  const asked = await readSpreadsheet(database(), workspace.id, spreadsheetId);
  if (!asked) return new Response("Not found", { status: 404 });
  const { state, problem } = asked;
  return Response.json({ state, problem });
}
