import { problemWithSecretKey } from "@z8x/core/triggers";

/** Why the web app must not start in production. Empty when it may. */
export function problemsWithSettings(
  env: Record<string, string | undefined>,
): string[] {
  const problem = problemWithSecretKey(env.WEBHOOK_SECRET_KEY);
  return problem ? [problem] : [];
}
