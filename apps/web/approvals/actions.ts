"use server";

import { answerApproval } from "@z8x/adapters/postgres";
import { refresh } from "next/cache";
import { requireWorkspace } from "../auth/workspace";
import { database } from "../database";
import type { Outcome } from "../workflows/actions";

/**
 * Saves a person's answer. `texts` are the texts as they approve them, or null for
 * a no.
 */
export async function answerApprovalAction(
  approvalId: string,
  texts: string[] | null,
): Promise<Outcome<object>> {
  const { workspace } = await requireWorkspace();
  const answer = await answerApproval(
    database(),
    { workspaceId: workspace.id, approvalId: String(approvalId) },
    texts === null
      ? { answer: "rejected" }
      : { answer: "approved", texts: texts.map(String) },
  );
  refresh();
  switch (answer) {
    case null:
      return {
        problem: "This question was not found. Its workflow may be deleted.",
      };
    case "too-late":
      return {
        problem:
          "Too late: someone has answered already, the time was over, or the run was stopped.",
      };
    case "answered":
      return {};
  }
}
