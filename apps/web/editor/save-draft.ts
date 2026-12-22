import type { EditorCheck } from "./check";
import type { SaveAnswer, SaveRequest } from "./lib/saver";

export interface SavedAnswer extends EditorCheck {
  hasChanges: boolean;
}

/** What the save route answers, as JSON. */
export type DraftAnswer = Exclude<
  SaveAnswer<SavedAnswer>,
  { result: "signed-out" }
>;

/** Sends a draft to the save route. Throws when no answer came. */
export async function sendDraft(
  workflowId: string,
  { draft, revision, keepalive }: SaveRequest,
): Promise<SaveAnswer<SavedAnswer>> {
  const response = await fetch(`/api/workflows/${workflowId}/draft`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ draft, revision }),
    keepalive,
    // Without a session, the route sends the browser to the login page.
    redirect: "manual",
  });
  if (response.type === "opaqueredirect") return { result: "signed-out" };
  if (response.status >= 500) throw new Error(`Answer ${response.status}`);
  return (await response.json()) as DraftAnswer;
}
