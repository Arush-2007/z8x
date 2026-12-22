import { problemWithSecretKey } from "@z8x/core/triggers";

type Env = Record<string, string | undefined>;

/** The values in `.env.example`. Everybody can read them. */
const EXAMPLES = {
  BETTER_AUTH_SECRET:
    "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100",
  BETTER_AUTH_URL: "http://localhost:3000",
};

/** Why the web app must not start in production. Empty when it may. */
export function problemsWithSettings(env: Env): string[] {
  return [
    problemWithSecretKey(env.WEBHOOK_SECRET_KEY),
    problemWithAuthSecret(env.BETTER_AUTH_SECRET),
    problemWithAuthUrl(env.BETTER_AUTH_URL),
    env.SIGN_UP_EMAILS?.trim()
      ? null
      : "SIGN_UP_EMAILS is not set. List the addresses that may sign up, or * for everyone.",
  ].filter((problem) => problem !== null);
}

function problemWithAuthSecret(secret = ""): string | null {
  if (secret === EXAMPLES.BETTER_AUTH_SECRET) {
    return "BETTER_AUTH_SECRET is still the example from .env.example, which everybody can read.";
  }
  return secret.length < 32
    ? "BETTER_AUTH_SECRET needs at least 32 characters."
    : null;
}

function problemWithAuthUrl(url = ""): string | null {
  if (url === EXAMPLES.BETTER_AUTH_URL) {
    return "BETTER_AUTH_URL is still the example from .env.example.";
  }
  return /^https?:\/\//.test(url) && URL.canParse(url)
    ? null
    : "BETTER_AUTH_URL must be the address of the web app, such as https://app.example.com.";
}
