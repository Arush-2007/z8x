import { setTimeout as wait } from "node:timers/promises";
import { saveDraft } from "@z8x/adapters/postgres";
import { workflowDraft } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { requireWorkspace } from "../../../../../auth/workspace";
import { database } from "../../../../../database";
import { checkForEditor } from "../../../../../editor/check";
import { isRevision } from "../../../../../editor/lib/revision";
import type { DraftAnswer } from "../../../../../editor/save-draft";
import { readBody } from "../../../../../read-body";

const answer = (body: DraftAnswer, status = 200) =>
  Response.json(body, { status });
const refuse = (status: number, message: string) =>
  answer({ result: "refused", message }, status);

/** Saves the draft that the editor sends, and answers what is wrong with it. */
export async function PUT(
  request: Request,
  { params }: RouteContext<"/api/workflows/[workflowId]/draft">,
): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const { workflowId } = await params;

  const body = await readBody(request, limits.draft.bytes);
  if (!body) {
    return refuse(
      413,
      `A workflow can hold at most ${limits.draft.bytes / 1_000_000} MB.`,
    );
  }
  const sent = parsed(body);
  const { data: draft } = workflowDraft.safeParse(sent?.draft);
  if (!draft || !isRevision(sent?.revision)) {
    return refuse(400, "This is not a workflow that can be saved.");
  }
  if (draft.steps.length > limits.draft.steps) {
    return refuse(
      400,
      `A workflow can have at most ${limits.draft.steps} steps. This one has ${draft.steps.length}.`,
    );
  }

  const scope = { workspaceId: workspace.id, workflowId };
  const { revision } = sent;
  const save = () => saveDraft(database(), scope, { draft, revision });
  let saved = await save();
  // A page that closes sends its last draft behind one that is still on its way.
  // If it came first, the other one is about to arrive.
  for (let tries = 0; tries < 10; tries++) {
    if (saved?.result !== "outdated" || saved.revision >= revision) break;
    await wait(200);
    saved = await save();
  }
  if (!saved) return answer({ result: "not-found" }, 404);
  if (saved.result === "outdated") return answer({ result: "outdated" }, 409);
  return answer({
    result: "saved",
    revision: saved.revision,
    saved: { hasChanges: saved.hasChanges, ...checkForEditor(draft) },
  });
}

function parsed(body: Uint8Array): { draft?: unknown; revision?: unknown } {
  try {
    return Object(JSON.parse(new TextDecoder().decode(body)));
  } catch {
    return {};
  }
}
