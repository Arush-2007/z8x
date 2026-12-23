import { listLogins } from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import { requireWorkspace } from "../../../auth/workspace";
import { type PastedKey, saveKey } from "../../../credentials/save-key";
import type { LoginChoice } from "../../../credentials/shown-logins";
import { shownLogins } from "../../../credentials/shown-logins";
import { loginTools } from "../../../credentials/tools";
import { readBody } from "../../../read-body";

/** How to log in to one app, and the logins for it that are saved already. */
export async function GET(request: Request): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const app = new URL(request.url).searchParams.get("app") ?? "";
  const tools = loginTools();
  const login = shownLogins(tools).find((login) => login.app === app);
  if (!login) return problem(404, "This app is not available yet.");
  const saved = await listLogins(tools.database, {
    workspaceId: workspace.id,
    app,
  });
  return Response.json({
    login,
    saved: saved.map(({ id, name, accountName, scopes, refusedAt }) => ({
      id,
      name,
      accountName,
      scopes,
      isRefused: refusedAt !== null,
    })),
  } satisfies LoginChoice);
}

/** Saves a pasted key. It never comes back to the browser. */
export async function POST(request: Request): Promise<Response> {
  const { workspace } = await requireWorkspace();
  // In JSON, a character can take six bytes. No key has more than three fields.
  const body = await readBody(request, limits.charactersPerSecret * 6 * 3);
  if (!body) return problem(413, "This key is too long.");
  return Response.json(await saveKey(loginTools(), workspace.id, sentIn(body)));
}

function sentIn(body: Uint8Array): PastedKey {
  try {
    return Object(JSON.parse(new TextDecoder().decode(body)));
  } catch {
    return {};
  }
}

const problem = (status: number, message: string) =>
  Response.json({ problem: message }, { status });
