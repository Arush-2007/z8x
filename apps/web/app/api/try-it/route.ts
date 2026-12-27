import { readTimeZone } from "@z8x/adapters/postgres";
import type { JsonObject } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { nodes } from "@z8x/nodes";
import { requireWorkspace } from "../../../auth/workspace";
import { database } from "../../../database";
import { readBody } from "../../../read-body";

/**
 * What one item of a step's list makes of an example, calculated by the code that
 * runs it. The panel asks while a person types, and nothing is saved.
 */
export async function POST(request: Request): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const body = await readBody(request, limits.triedItemBytes);
  if (!body) return problem(413, "This is too long to try.");
  const sent = askedIn(new TextDecoder().decode(body));
  if (!sent) return problem(400, "This cannot be tried.");
  const { type, version, setting, item, example } = sent;
  const { tryIt = {} } = nodes.find(type, version) ?? {};
  const run = Object.hasOwn(tryIt, setting) ? tryIt[setting] : undefined;
  if (!run) return problem(404, "This cannot be tried.");
  const timeZone = await readTimeZone(database(), workspace.id);
  return Response.json({ tried: run({ item, example, timeZone }) });
}

const problem = (status: number, message: string) =>
  Response.json({ problem: message }, { status });

function askedIn(body: string) {
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  const { type, version, setting, item, example } = (sent ?? {}) as Record<
    string,
    unknown
  >;
  return typeof type === "string" &&
    typeof version === "number" &&
    typeof setting === "string" &&
    typeof example === "string" &&
    item !== null &&
    typeof item === "object" &&
    !Array.isArray(item)
    ? { type, version, setting, item: item as JsonObject, example }
    : null;
}
