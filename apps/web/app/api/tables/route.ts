import { setTimeout as pause } from "node:timers/promises";
import { askTable, forgetTable, takeTableAnswer } from "@z8x/adapters/postgres";
import type { TableAnswer } from "@z8x/core/contracts";
import { limits } from "@z8x/core/limits";
import { nodes } from "@z8x/nodes";
import { requireWorkspace } from "../../../auth/workspace";
import { database } from "../../../database";
import type { WantedTable } from "../../../editor/panel/requests";
import { readBody } from "../../../read-body";

const LOOK_AGAIN_MS = 100;
/** A little longer than the worker takes at most. */
const LONGEST_MS = (limits.secondsPerTable + 3) * 1_000;
const MOST_BYTES = 10_000;

/**
 * What a table in somebody's app is like now, such as the columns of a tab. Only
 * the worker can open the saved login, so this asks it and waits.
 */
export async function POST(request: Request): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const body = await readBody(request, MOST_BYTES);
  const wanted = body && wantedIn(new TextDecoder().decode(body));
  if (!wanted) return problem(400, "This cannot be read.");
  const node = nodes.find(wanted.type, wanted.version);
  if (!node?.readTable || !node.connection) {
    return problem(404, "This kind of step no longer exists.");
  }
  const { app } = node.connection;
  const asked = await askTable(database(), {
    ...wanted,
    app,
    workspaceId: workspace.id,
  });
  if (asked === "no-login") {
    return problem(404, "The login that this step used no longer exists.");
  }
  if (asked === "too-many") {
    return problem(429, "That was a lot at once. Try again in a minute.");
  }

  const end = Date.now() + LONGEST_MS;
  while (Date.now() < end && !request.signal.aborted) {
    const answer = await takeTableAnswer(database(), workspace.id, asked.id);
    if (answer) return Response.json(answer satisfies TableAnswer);
    await pause(LOOK_AGAIN_MS);
  }
  await forgetTable(database(), workspace.id, asked.id);
  return problem(504, "This took too long. Try again.");
}

const problem = (status: number, message: string) =>
  Response.json({ problem: message }, { status });

function wantedIn(body: string): WantedTable | null {
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  const {
    type,
    version,
    connectionId,
    file,
    tab,
    headingRow = 1,
  } = Object(sent);
  return typeof type === "string" &&
    Number.isInteger(version) &&
    typeof connectionId === "string" &&
    typeof file === "string" &&
    (tab === null || typeof tab === "string") &&
    isRow(headingRow)
    ? { type, version, connectionId, file, tab, headingRow }
    : null;
}

/** The step's own code says which rows it accepts. This one fits the database. */
const isRow = (row: unknown): row is number =>
  Number.isInteger(row) && Math.abs(Number(row)) < 1_000_000;
