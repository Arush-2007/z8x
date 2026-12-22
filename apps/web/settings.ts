import { problemWithSecretKey } from "@z8x/core/triggers";

type Env = Record<string, string | undefined>;

/** The values in `.env.example`. Everybody can read them. */
const EXAMPLES = {
  BETTER_AUTH_SECRET:
    "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100",
  BETTER_AUTH_URL: "http://localhost:3000",
  WEBHOOK_DIRECT_URL: "http://localhost:3000",
  WEBHOOK_INBOX_URL: "http://localhost:3000",
};

/** Why the web app must not start in production. Empty when it may. */
export function problemsWithSettings(env: Env): string[] {
  return [
    problemWithSecretKey(env.WEBHOOK_SECRET_KEY),
    problemWithAuthSecret(env.BETTER_AUTH_SECRET),
    problemWithAddress(env, "BETTER_AUTH_URL", "https://app.example.com"),
    // Customers paste these into other apps, so a wrong one is hard to take back.
    problemWithAddress(env, "WEBHOOK_DIRECT_URL", "https://hooks.example.com"),
    problemWithAddress(env, "WEBHOOK_INBOX_URL", "https://inbox.example.com"),
    env.KMS_KEY_ARN?.startsWith("arn:")
      ? null
      : "KMS_KEY_ARN must be the ARN of the AWS key that locks saved logins. LOCAL_MASTER_KEY works only in development.",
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

function problemWithAddress(
  env: Env,
  name: "BETTER_AUTH_URL" | "WEBHOOK_DIRECT_URL" | "WEBHOOK_INBOX_URL",
  such: string,
): string | null {
  const url = env[name] ?? "";
  if (url === EXAMPLES[name]) {
    return `${name} is still the example from .env.example.`;
  }
  return /^https?:\/\//.test(url) && URL.canParse(url)
    ? null
    : `${name} must be an address of the web app, such as ${such}.`;
}
