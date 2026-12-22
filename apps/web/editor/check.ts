import type { WorkflowDraft } from "@z8x/core/contracts";
import { checkDraft, type DraftCheck } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { needsRealEvent } from "./lib/real-event";

/** What the server finds in a draft. The editor shows it after every save. */
export interface EditorCheck extends DraftCheck {
  /** Why “Execute workflow” cannot try this workflow, or null if it can. */
  needsEvent: { step: string; trigger: string } | null;
}

/** Only for the server: it knows every node, and they are too heavy to send. */
export function checkForEditor(draft: WorkflowDraft): EditorCheck {
  return {
    ...checkDraft(draft, nodes),
    needsEvent: needsRealEvent(
      draft,
      ({ type, version }) => nodes.find(type, version)?.start?.kind ?? null,
    ),
  };
}
