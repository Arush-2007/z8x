import { requireWorkspace } from "../../../auth/workspace";
import { receiveLogin } from "../../../credentials/log-in";
import { loginTools } from "../../../credentials/tools";

/** Where every app sends the person back to. */
export async function GET(request: Request): Promise<Response> {
  const { workspace } = await requireWorkspace();
  return receiveLogin(loginTools(), workspace.id, request);
}
