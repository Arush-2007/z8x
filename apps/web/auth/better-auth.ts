import {
  countSignInTry,
  endPasswordLinks,
  ensureWorkspace,
  forgetSignInTries,
  markEmailVerified,
} from "@z8x/adapters/postgres";
import { limits } from "@z8x/core/limits";
import {
  type AuthContext,
  type BetterAuthPlugin,
  betterAuth,
} from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
} from "better-auth/api";
import { database, setting } from "../database";
import { accountEmails } from "./emails";
import { newMark, readMark } from "./known-browser";
import { LINK_SECONDS } from "./links";
import { RESET_PASSWORD } from "./pages";
import { passwords } from "./passwords";
import { providers } from "./providers";
import { SHORTEST_PASSWORD } from "./shortest-password";
import { maySignUp } from "./sign-up-list";

const SIGN_IN = "/sign-in/email";
const DAY_SECONDS = 24 * 60 * 60;

/** For each address on the internet. Every one of these can cost us an email. */
const emailRequests = {
  window: 60 * 60,
  max: limits.accountEmailRequestsPerHourPerVisitor,
};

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

/** The requests that chose a new password through a link, and for whom. */
const newPasswords = new WeakMap<Request, string>();

/** The cookie of `known-browser.ts`. Browsers keep one for 400 days at most. */
const knownBrowser = ({
  createAuthCookie,
}: Pick<AuthContext, "createAuthCookie">) =>
  createAuthCookie("known_browser", { maxAge: 400 * DAY_SECONDS });

const create = () =>
  betterAuth({
    baseURL: setting("BETTER_AUTH_URL"),
    secret: setting("BETTER_AUTH_SECRET"),
    database: prismaAdapter(database(), { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: SHORTEST_PASSWORD,
      password: passwords,
      // Otherwise anybody who knows an invited address could sign up with it.
      requireEmailVerification: true,
      sendResetPassword: ({ user, url }) =>
        accountEmails.newPassword(user, url),
      resetPasswordTokenExpiresIn: LINK_SECONDS,
      // Whoever knew the old password is signed out.
      revokeSessionsOnPasswordReset: true,
      // The link was in an email to this address, so it is theirs.
      onPasswordReset: async ({ user }, request) => {
        await markEmailVerified(database(), user.id);
        await endPasswordLinks(database(), user.id);
        if (request) newPasswords.set(request, user.email);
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
    // Without these, one visitor could sign up with a new made-up address every few
    // seconds, and use up the emails that we can send in a day.
    rateLimit: {
      // Several copies of the web app run, and each has a memory of its own.
      storage: "database",
      modelName: "visitorRequests",
      customRules: {
        "/sign-up/email": emailRequests,
        "/request-password-reset": emailRequests,
        "/send-verification-email": emailRequests,
      },
    },
    // Better Auth itself limits only the tries from each visitor's address, and
    // whoever has many of those could go on for ever.
    hooks: {
      before: createAuthMiddleware(async (context) => {
        const email = context.body?.email;
        if (context.path !== SIGN_IN || typeof email !== "string") return;
        const { name } = knownBrowser(context.context);
        const browser = await readMark(context.getCookie(name), email);
        // The same for an address without an account, so it never tells.
        if (await countSignInTry(database(), email, browser)) return;
        throw new APIError("TOO_MANY_REQUESTS", {
          code: "TOO_MANY_TRIES",
          message: `Too many tries for this email address. Wait ${limits.signInTries.minutes} minutes, or choose a new password with “Forgot password?”.`,
        });
      }),
      after: createAuthMiddleware(async (context) => {
        const { newSession } = context.context;
        const email =
          newSession?.user.email ??
          (context.request && newPasswords.get(context.request));
        if (!email) return;
        const { name, attributes } = knownBrowser(context.context);
        const browser = await readMark(context.getCookie(name), email);
        await forgetSignInTries(database(), email, browser);
        if (browser) return;
        const mark = await newMark(email);
        if (mark) context.setCookie(name, mark, attributes);
      }),
    },
    onAPIError: { errorURL: "/login" },
    // Pages only read the session, so its end is fixed when it begins. The privacy
    // policy names the 30 days.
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
