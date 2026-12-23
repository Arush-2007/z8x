import type {
  Connection,
  SealedConnection,
} from "../contracts/connection-store";
import type { KeyVault } from "../contracts/key-vault";
import { PermanentError } from "../node-format/errors";

/** Opens a saved sign-in. Only the worker has a `KeyVault` that can. */
export async function openConnection(
  keys: Pick<KeyVault, "open">,
  workspaceId: string,
  { id, app, sealed }: SealedConnection,
): Promise<Connection> {
  return { id, app, secrets: secretsIn(await keys.open(workspaceId, sealed)) };
}

/** What `KeyVault.seal` was given: the secrets as a JSON record of texts. */
function secretsIn(text: string): Record<string, string> {
  try {
    const secrets = JSON.parse(text);
    if (secrets !== null && typeof secrets === "object") return secrets;
  } catch {
    // The error of `JSON.parse` quotes the text, and this one holds secrets.
  }
  throw new PermanentError("This connection is damaged. Connect it again.");
}
