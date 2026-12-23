import { NO_KEY } from "@z8x/adapters/keys";
import type { SealedSecret } from "@z8x/core/contracts";
import type { LoginTools } from "./tools";

/** Seals the secrets of a login. From here on the web app cannot read them. */
export async function sealSecrets(
  { sealer }: Pick<LoginTools, "sealer">,
  workspaceId: string,
  secrets: Record<string, string>,
): Promise<SealedSecret | { problem: string }> {
  if (!sealer) return { problem: NO_KEY };
  try {
    return await sealer.seal(workspaceId, JSON.stringify(secrets));
  } catch {
    // The adapter has logged why.
    return {
      problem: "The login could not be saved at the moment. Try again later.",
    };
  }
}
