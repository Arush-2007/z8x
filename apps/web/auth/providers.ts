type Env = Record<string, string | undefined>;

export type Provider = "github" | "google";

/**
 * The apps people can sign in with. One without its two keys is left out, both
 * here and on the login page.
 */
export function providers(env: Env) {
  const github = keys(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET);
  const google = keys(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
  return { ...(github && { github }), ...(google && { google }) };
}

export const providerNames = (env: Env) =>
  Object.keys(providers(env)) as Provider[];

const keys = (clientId?: string, clientSecret?: string) =>
  clientId && clientSecret
    ? // GitHub also signs in people whose address it has not checked.
      { clientId, clientSecret, requireEmailVerification: true }
    : undefined;
