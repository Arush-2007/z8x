import type { JsonObject } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { nodes } from "@z8x/nodes";
import { requireWorkspace } from "../../../auth/workspace";
import { problemsWith } from "../../../editor/panel/check";
import { readBody } from "../../../read-body";

/** Checks the settings of one step, before the panel saves them. */
export async function POST(request: Request): Promise<Response> {
  await requireWorkspace();
  const body = await readBody(request, limits.webhookBodyBytes);
  if (!body) return problem(413, "These settings are too long.");
  const sent = stepIn(new TextDecoder().decode(body));
  if (!sent) return problem(400, "These settings cannot be read.");
  const node = nodes.find(sent.type, sent.version);
  if (!node) return problem(404, "This kind of step no longer exists.");
  return Response.json({ problems: problemsWith(node, sent.settings) });
}

const problem = (status: number, message: string) =>
  Response.json({ problem: message }, { status });

function stepIn(
  body: string,
): { type: string; version: number; settings: JsonObject } | null {
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  const { type, version, settings } = (sent ?? {}) as Record<string, unknown>;
  return typeof type === "string" &&
    typeof version === "number" &&
    settings !== null &&
    typeof settings === "object" &&
    !Array.isArray(settings)
    ? { type, version, settings: settings as JsonObject }
    : null;
}
