import { requireWorkspace } from "../../../auth/workspace";
import { startLogin } from "../../../credentials/log-in";
import { loginTools } from "../../../credentials/tools";

/** Where every “Log in to …” button leads. */
export async function GET(request: Request): Promise<Response> {
  const { workspace } = await requireWorkspace();
  return startLogin(loginTools(), workspace.id, request);
}
