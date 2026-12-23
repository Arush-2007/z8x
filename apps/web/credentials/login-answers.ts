/** Why a login at an app did not work. It comes back in the address. */
const TEXTS = {
  refused: "The app says that you did not allow it, so nothing was connected.",
  failed: "The app did not complete the login. Try again.",
  incomplete:
    "A permission was left out that every login needs. Try again, and allow everything on that page.",
  "not-reached": "The app could not be reached. Try again in a moment.",
  expired:
    "This login took too long, or it was started in another browser. Try again.",
  "not-available": "This app is not available yet.",
  "not-saved": "The login could not be saved at the moment. Try again later.",
} as const;

export type LoginAnswer = keyof typeof TEXTS;

/**
 * For a login that worked, but allows less than we asked for. Null if nothing is
 * missing. `missing` comes from the address, so only what has a name is told.
 */
export function textOfMissing(
  missing: string | null,
  names: Record<string, string>,
): string | null {
  const known = (missing ?? "")
    .split(" ")
    .flatMap((scope) => (Object.hasOwn(names, scope) ? [names[scope]] : []));
  return known.length > 0
    ? `Connected, but you did not allow: ${known.join(", ")}. Workflows that need this with this account will wait. To allow it, open such a step and press “Allow”.`
    : null;
}

/** Null for anything else that somebody writes into the address. */
export const textOfAnswer = (answer: string | null): string | null =>
  answer !== null && Object.hasOwn(TEXTS, answer)
    ? TEXTS[answer as LoginAnswer]
    : null;
