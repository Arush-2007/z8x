import { readVisitor } from "@z8x/adapters/postgres";
import { beforeAll, beforeEach, vi } from "vitest";
import * as route from "../apps/web/app/api/auth/[...all]/route";
import { auth } from "../apps/web/auth/better-auth";
import { testDatabase } from "./database";
import { testServer } from "./server";

export const address = "https://app.example.com";
export const password = "a long password";

/** The web app's sign-in, on a database of its own. */
export function signInTest() {
  const database = testDatabase();

  beforeAll(async () => {
    const [row] = await database().$queryRaw<{ name: string }[]>`
      SELECT current_database() AS name`;
    const url = new URL(testServer());
    url.pathname = row?.name ?? "";
    // The web app reads these the first time it is called.
    vi.stubEnv("DATABASE_URL", url.href);
    vi.stubEnv("BETTER_AUTH_URL", address);
    vi.stubEnv("BETTER_AUTH_SECRET", "s".repeat(32));
    vi.stubEnv("GOOGLE_CLIENT_ID", "google-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "google-secret");
    vi.stubEnv("GITHUB_CLIENT_ID", "");
    vi.stubEnv("GITHUB_CLIENT_SECRET", "");
  });
  beforeEach(async () => {
    vi.stubEnv("SIGN_UP_EMAILS", "*");
    await database().user.deleteMany();
    await database().workspace.deleteMany();
    await database().email.deleteMany();
    await database().signInTries.deleteMany();
  });

  /** Sends what a browser sends, and keeps the cookies like one. */
  function browser() {
    const cookies = new Map<string, string>();
    const headers = () => ({
      origin: address,
      "content-type": "application/json",
      cookie: [...cookies]
        .map(([name, value]) => `${name}=${value}`)
        .join("; "),
    });
    const keep = (response: Response) => {
      for (const line of response.headers.getSetCookie()) {
        const [, name = "", value = ""] = line.match(/^([^=]+)=([^;]*)/) ?? [];
        cookies.set(name, value);
      }
      return response;
    };
    return {
      cookies,
      post: async (path: string, body: object) =>
        keep(
          await route.POST(
            new Request(`${address}/api/auth${path}`, {
              method: "POST",
              headers: headers(),
              body: JSON.stringify(body),
            }),
          ),
        ),
      open: async (url: string) =>
        keep(await route.GET(new Request(url, { headers: headers() }))),
      /** What `requireWorkspace` does for a page. */
      async visitor() {
        const token = await auth().api.readSessionToken({
          headers: new Headers(headers()),
        });
        return token ? readVisitor(database(), token) : null;
      },
    };
  }

  const signUp = (email: string, by = browser()) =>
    by.post("/sign-up/email", {
      name: email,
      email,
      password,
      callbackURL: "/login",
    });
  const signIn = (email: string, by = browser(), typed = password) =>
    by.post("/sign-in/email", {
      email,
      password: typed,
      callbackURL: "/login",
    });

  /** Goes through the sign-in with Google, with Google's answers made up here. */
  async function signInWithGoogle(
    email: string,
    { isVerified = true, account = "own" } = {},
  ) {
    const person = browser();
    const start = await person.post("/sign-in/social", {
      provider: "google",
      callbackURL: "/workflows",
    });
    const google = new URL(((await start.json()) as { url: string }).url);
    const token = (part: object) =>
      Buffer.from(JSON.stringify(part)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const idToken = [
      token({ alg: "none" }),
      token({
        iss: "https://accounts.google.com",
        aud: "google-id",
        sub: `google-${account}-${email}`,
        email,
        email_verified: isVerified,
        name: "Asha",
        iat: now,
        exp: now + 600,
      }),
      "signature",
    ].join(".");
    vi.stubGlobal("fetch", async () =>
      Response.json({
        access_token: "google-access-token",
        id_token: idToken,
        token_type: "Bearer",
        expires_in: 3600,
      }),
    );
    try {
      const back = new URL(`${address}/api/auth/callback/google`);
      back.searchParams.set("code", "code");
      back.searchParams.set("state", google.searchParams.get("state") ?? "");
      const response = await person.open(back.href);
      return { person, google, location: response.headers.get("location") };
    } finally {
      vi.unstubAllGlobals();
    }
  }

  /** Every email about signing in that this address was sent, newest first. */
  const emailsTo = (to: string) =>
    database().email.findMany({
      where: { toAddress: to },
      orderBy: { createdAt: "desc" },
    });
  /** The link in the newest one. */
  const linkTo = async (to: string) => {
    const [email] = await emailsTo(to);
    return email?.text?.match(/https:\S+/)?.[0] ?? "";
  };

  return {
    database,
    browser,
    signUp,
    signIn,
    signInWithGoogle,
    emailsTo,
    linkTo,
    /** Signs up, opens the link in the email, and signs in. */
    async join(email: string, by = browser()) {
      await signUp(email, by);
      await by.open(await linkTo(email));
      await signIn(email, by);
      return by;
    },
  };
}
