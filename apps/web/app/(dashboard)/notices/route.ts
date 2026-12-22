import { listNotices } from "@z8x/adapters/postgres";
import { requireWorkspace } from "../../../auth/workspace";
import { database } from "../../../database";

/** What the bell lists. */
export async function GET(): Promise<Response> {
  const { workspace } = await requireWorkspace();
  return Response.json(
    await listNotices(database(), { workspaceId: workspace.id }),
  );
}
