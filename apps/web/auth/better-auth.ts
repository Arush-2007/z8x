import { ensureWorkspace } from "@z8x/adapters/postgres";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { database, setting } from "../database";
import { providers } from "./providers";
import { SHORTEST_PASSWORD } from "./shortest-password";
import { maySignUp } from "./sign-up-list";

const DAY_SECONDS = 24 * 60 * 60;

/**
 * Reads the session's token from the cookie and checks its signature, without
 * the database. It has no address, so only our own code can call it.
 */
const tokenReader = {
  id: "token-reader",
  endpoints: {
    readSessionToken: createAuthEndpoint.serverOnly(
      { method: "GET", requireHeaders: true },
      ({ context, getSignedCookie }) =>
        getSignedCookie(context.authCookies.sessionToken.name, context.secret),
    ),
  },
} satisfies BetterAuthPlugin;

const create = () =>
  betterAuth({
    baseURL: setting("BETTER_AUTH_URL"),
    secret: setting("BETTER_AUTH_SECRET"),
    database: prismaAdapter(database(), { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: SHORTEST_PASSWORD,
    },
    // Asks for the name and email only. Connecting Google Sheets is separate.
    socialProviders: providers(process.env),
    account: { encryptOAuthTokens: true },
    onAPIError: { errorURL: "/login" },
    // Pages only read the session, so its end is fixed when it begins.
    session: { expiresIn: 30 * DAY_SECONDS, disableSessionRefresh: true },
    databaseHooks: {
      user: {
        create: {
          // Every way of signing up comes through here.
          before: async ({ email }) => {
            if (maySignUp(email, process.env.SIGN_UP_EMAILS)) return;
            throw new APIError("FORBIDDEN", {
              code: "SIGN_UP_NOT_ALLOWED",
              message:
                "This email address is not invited yet. Ask us to add it, then sign up again.",
            });
          },
          after: async ({ id }) => {
            try {
              await ensureWorkspace(database(), id);
            } catch (error) {
              // The person exists now. Their first page makes it instead.
              console.error("A new person has no workspace yet", error);
            }
          },
        },
      },
    },
    plugins: [tokenReader],
  });

let created: ReturnType<typeof create> | undefined;

/** Made by the first request, because a build has no settings. */
export function auth() {
  created ??= create();
  return created;
}
