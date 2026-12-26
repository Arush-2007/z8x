"use server";

import { askSpreadsheet } from "@z8x/adapters/postgres";
import { requireWorkspace } from "../auth/workspace";
import { database } from "../database";
import type { Outcome } from "../workflows/actions";

/** Asks the worker to make the file. */
export async function askSpreadsheetAction(
  workflowId: string,
  month: string,
): Promise<Outcome<{ id: string }>> {
  const { workspace } = await requireWorkspace();
  const id = await askSpreadsheet(
    database(),
    { workspaceId: workspace.id, workflowId: String(workflowId) },
    String(month),
  );
  return id
    ? { id }
    : {
        problem:
          "This month is not there any more, or its workflow was deleted.",
      };
}
