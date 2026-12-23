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

/** Null for anything else that somebody writes into the address. */
export const textOfAnswer = (answer: string | null): string | null =>
  answer !== null && Object.hasOwn(TEXTS, answer)
    ? TEXTS[answer as LoginAnswer]
    : null;
