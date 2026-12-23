import { askGoogle } from "./ask";
import { GoogleProblem } from "./problem";
import { loadOAuth, type TokenAnswer } from "./scripts";

/** The account that the token must be for. */
export interface WantedAccount {
  clientId: string;
  scopes: string[];
  /** Null when nobody knows it. */
  email: string | null;
}

interface Token {
  text: string;
  until: number;
}

/**
 * Tokens for the browser alone, by email address. Google gives them for an hour,
 * and they are gone when the page is. They never reach our server, and the saved
 * ones never leave it.
 */
const tokens = new Map<string, Token>();
/** Somebody chose the wrong account here, so Google must ask again. */
const mistaken = new Set<string>();

const EARLY_MS = 60_000;

/**
 * A token for the files that this account has chosen, or null if the person
 * closed Google's window. Call it right after a click, or the browser blocks that
 * window.
 */
export async function tokenFor(wanted: WantedAccount): Promise<string | null> {
  const place = wanted.email ?? "";
  const known = tokens.get(place);
  if (known && known.until > Date.now()) return known.text;
  const token = await askForToken(wanted, mistaken.has(place));
  if (!token) return null;
  const email = await emailOf(token.text);
  // The worker reads with the connected account. It could not open a file that
  // another one has chosen.
  if (wanted.email && email.toLowerCase() !== wanted.email.toLowerCase()) {
    mistaken.add(place);
    throw new GoogleProblem(
      `You chose ${email} at Google, but this step uses ${wanted.email}. Try again with ${wanted.email}, or choose another account above.`,
    );
  }
  mistaken.delete(place);
  tokens.set(place, token);
  return token.text;
}

/** For when Google no longer accepts it. */
export function forgetToken(text: string): void {
  for (const [place, token] of tokens) {
    if (token.text === text) tokens.delete(place);
  }
}

async function askForToken(
  { clientId, scopes, email }: WantedAccount,
  chooseAgain: boolean,
): Promise<Token | null> {
  const oauth = await loadOAuth();
  const answer = await new Promise<TokenAnswer | null>((resolve, reject) =>
    oauth
      .initTokenClient({
        client_id: clientId,
        scope: scopes.join(" "),
        include_granted_scopes: false,
        // Without a prompt, Google asks only what it does not know yet.
        prompt: chooseAgain ? "select_account" : "",
        login_hint: email ?? "",
        callback: resolve,
        error_callback: ({ type }) =>
          type === "popup_closed"
            ? resolve(null)
            : reject(
                new GoogleProblem(
                  type === "popup_failed_to_open"
                    ? "Your browser blocked Google's window. Allow pop-ups for this page, and try again."
                    : "Google's window did not open. Try again.",
                ),
              ),
      })
      .requestAccessToken(),
  );
  if (!answer || answer.error === "access_denied") return null;
  const { access_token: text, expires_in: seconds } = answer;
  if (!text) throw new GoogleProblem("Google did not answer. Try again.");
  if (!oauth.hasGrantedAllScopes(answer, ...scopes)) {
    throw new GoogleProblem(
      "Google needs your permission to open the files that you choose. Try again and allow it.",
    );
  }
  return { text, until: Date.now() + Number(seconds) * 1000 - EARLY_MS };
}

async function emailOf(token: string): Promise<string> {
  const { user } = await askGoogle<{ user?: { emailAddress?: string } }>(
    token,
    "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)",
  );
  return user?.emailAddress ?? "another account";
}
