import { readLoginsOf, type Visitor } from "@z8x/adapters/postgres";
import type { WorkflowDraft } from "@z8x/core/contracts";
import { checkDraft, type DraftCheck } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { database } from "../database";
import { needsRealEvent } from "./lib/real-event";

/** What the server finds in a draft. The editor shows it after every save. */
export interface EditorCheck extends DraftCheck {
  /** Why “Execute workflow” cannot try this workflow, or null if it can. */
  needsEvent: { step: string; trigger: string } | null;
}

/** Only for the server: it knows every node, and they are too heavy to send. */
export async function checkForEditor(
  draft: WorkflowDraft,
  { id: workspaceId, plan }: Visitor["workspace"],
): Promise<EditorCheck> {
  const { steps } = draft;
  const logins = await readLoginsOf(database(), { workspaceId, steps });
  return {
    ...checkDraft(draft, nodes, logins, plan),
    needsEvent: needsRealEvent(
      draft,
      ({ type, version }) => nodes.find(type, version)?.start?.kind ?? null,
    ),
  };
}
