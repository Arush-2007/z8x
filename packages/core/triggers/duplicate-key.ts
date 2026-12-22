import { toHex } from "./webhook-secret";

/** A longer key is replaced by its hash, because Postgres limits index entries. */
const LONGEST = 200;

/**
 * The key that keeps one event from starting two runs. Keys are unique per
 * workflow, so it begins with the trigger's id: two triggers may use the same.
 *
 * @param events the key of every event that the run is for
 */
export async function duplicateKey(
  triggerId: string,
  events: string[],
): Promise<string> {
  const [only] = events;
  const key =
    events.length === 1 && only !== undefined ? only : JSON.stringify(events);
  if (key.length <= LONGEST) return `${triggerId}:${key}`;
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  return `${triggerId}:sha256:${toHex(hash)}`;
}
