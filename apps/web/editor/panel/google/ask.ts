import { GoogleProblem } from "./problem";

const LONGEST_MS = 20_000;

/** Google said no. */
export class GoogleRefusal extends GoogleProblem {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Reads from one of Google's APIs, straight from the browser. */
export async function askGoogle<Answer>(
  token: string,
  url: string,
): Promise<Answer> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(LONGEST_MS),
    });
    if (response.ok) return await response.json();
  } catch {
    throw new GoogleProblem(
      "Google could not be reached. Check your connection and try again.",
    );
  }
  const text = await response.text().catch(() => "");
  throw new GoogleRefusal(wordsFor(response.status, text), response.status);
}

function wordsFor(status: number, text: string): string {
  if (/SERVICE_DISABLED|accessNotConfigured/.test(text)) {
    return "Google Sheets is not switched on for this platform.";
  }
  if (status === 401)
    return "Google wants to check your account again. Try once more.";
  if (status === 429 || /RATE_LIMIT|rateLimit/.test(text)) {
    return "Google is busy. Try again in a minute.";
  }
  if (status === 403 || status === 404) {
    return "This account cannot open the spreadsheet. It may be deleted, or not chosen with this account yet. Choose it again.";
  }
  return `Google answered with the error ${status}. Try again.`;
}
