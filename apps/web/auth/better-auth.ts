import {
  countSignInTry,
  endPasswordLinks,
  ensureWorkspace,
  forgetSignInTries,
  markEmailVerified,
} from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
} from "better-auth/api";
import { database, setting } from "../database";
import { accountEmails } from "./emails";
import { LINK_SECONDS } from "./links";
import { RESET_PASSWORD } from "./pages";
import { providers } from "./providers";
import { SHORTEST_PASSWORD } from "./shortest-password";
import { maySignUp } from "./sign-up-list";

const SIGN_IN = "/sign-in/email";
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

/** The requests that give a person another address. */
const newAddresses = new WeakSet<object>();

const create = () =>
  betterAuth({
    baseURL: setting("BETTER_AUTH_URL"),
    secret: setting("BETTER_AUTH_SECRET"),
    database: prismaAdapter(database(), { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: SHORTEST_PASSWORD,
      // Otherwise anybody who knows an invited address could sign up with it.
      requireEmailVerification: true,
      sendResetPassword: ({ user, url }) =>
        accountEmails.newPassword(user, url),
      resetPasswordTokenExpiresIn: LINK_SECONDS,
      // Whoever knew the old password is signed out.
      revokeSessionsOnPasswordReset: true,
      // The link was in an email to this address, so it is theirs.
      onPasswordReset: async ({ user }) => {
        await markEmailVerified(database(), user.id);
        await endPasswordLinks(database(), user.id);
        await forgetSignInTries(database(), user.email);
      },
      // The page says “check your inbox” either way, so it never tells who has
      // an account. If the first person never confirmed the address, they may
      // have been somebody else. So a new password decides whose it is.
      onExistingUserSignUp: async ({ user }) => {
        if (user.emailVerified) await accountEmails.alreadySignedUp(user);
        else {
          await auth().api.requestPasswordReset({
            body: { email: user.email, redirectTo: RESET_PASSWORD },
          });
        }
      },
    },
    emailVerification: {
      sendVerificationEmail: ({ user, url }) =>
        accountEmails.confirmAddress(user, url),
      sendOnSignIn: true,
      expiresIn: LINK_SECONDS,
      // The link alone signs nobody in. A stranger may have chosen the password,
      // and the owner of the address notices that only by using their own.
      autoSignInAfterVerification: false,
    },
    user: {
      changeEmail: {
        enabled: true,
        // First the old address agrees, and then the new one gets its own link.
        sendChangeEmailConfirmation: ({ user, newEmail, url }) =>
          accountEmails.approveNewAddress(user, newEmail, url),
      },
    },
    // Asks for the name and email only. Connecting Google Sheets is separate.
    socialProviders: providers(process.env),
    account: {
      encryptOAuthTokens: true,
      // Somebody else may have made the account with the same address, and would
      // still know its password.
      accountLinking: { disableImplicitLinking: true },
    },
    // Better Auth itself limits only the tries from each visitor's address, and
    // whoever has many of those could go on for ever.
    hooks: {
      before: createAuthMiddleware(async ({ path, body }) => {
        if (path !== SIGN_IN || typeof body?.email !== "string") return;
        // The same for an address without an account, so it never tells.
        if (await countSignInTry(database(), body.email)) return;
        throw new APIError("TOO_MANY_REQUESTS", {
          code: "TOO_MANY_TRIES",
          message: `Too many tries for this email address. Wait ${limits.signInTries.minutes} minutes, or choose a new password with “Forgot password?”.`,
        });
      }),
      after: createAuthMiddleware(async ({ path, body, context }) => {
        if (path !== SIGN_IN || !context.newSession) return;
        await forgetSignInTries(database(), body.email);
      }),
    },
    onAPIError: { errorURL: "/login" },
    // Pages only read the session, so its end is fixed when it begins.
    session: { expiresIn: 30 * DAY_SECONDS, disableSessionRefresh: true },
    databaseHooks: {
      user: {
        create: {
          // Every way of signing up comes through here.
          before: async ({ email, emailVerified }, context) => {
            // Google or GitHub did not check whose address it is. Saving the
            // person would let them in once the owner confirms the address.
            if (!emailVerified && context?.path !== "/sign-up/email") {
              throw new APIError("UNPROCESSABLE_ENTITY", {
                code: "ADDRESS_NOT_CHECKED",
                message: "This email address is not confirmed there.",
              });
            }
            if (maySignUp(email, process.env.SIGN_UP_EMAILS)) return;
            // Better Auth hides a 403 behind “check your inbox”.
            throw new APIError("UNPROCESSABLE_ENTITY", {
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
        update: {
          // Whoever still reads the old mailbox must not get in with a link there.
          before: async ({ email }, context) => {
            if (email && context) newAddresses.add(context);
          },
          after: async ({ id }, context) => {
            if (context && newAddresses.has(context)) {
              await endPasswordLinks(database(), id);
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
