import type { EmailSender } from "@z8x/core/contracts";
import {
  BusyError,
  PermanentError,
  TemporaryError,
} from "@z8x/core/node-format";

const ADDRESS = "https://api.resend.com/emails";
const LONGEST_MS = 15_000;
const DEFAULT_RETRY_AFTER_SECONDS = 60;

/** Sends through https://resend.com. */
export function resendEmailSender({
  apiKey,
  from,
}: {
  apiKey: string;
  /** Such as `Guideboard <hello@example.com>`, on a domain that Resend knows. */
  from: string;
}): EmailSender {
  return {
    async send({ id, to, subject, text, html }) {
      const response = await fetch(ADDRESS, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          // For a day, Resend answers a second one with this key without
          // delivering it again.
          "Idempotency-Key": id,
        },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
        signal: AbortSignal.timeout(LONGEST_MS),
      });
      if (response.ok) return;

      const { status } = response;
      const problem = (await response.json().catch(() => null)) as {
        name?: string;
        message?: string;
      } | null;
      const name = String(problem?.name ?? "");
      const message = `Resend answered ${status}: ${problem?.message ?? name}`;
      // The same email with another `from`, so an earlier try was accepted.
      if (name === "invalid_idempotent_request") return;
      if (status === 429) {
        const seconds = Number(response.headers.get("retry-after"));
        throw new BusyError(
          message,
          (seconds > 0 ? seconds : DEFAULT_RETRY_AFTER_SECONDS) * 1_000,
        );
      }
      // Only these are about the email. A wrong key or a domain that is not
      // checked yet can be corrected while the email waits.
      const isRefused = status === 400 || status === 422;
      throw isRefused && !/api key/i.test(message)
        ? new PermanentError(message)
        : new TemporaryError(message);
    },
  };
}

type Env = Record<string, string | undefined>;

/** Null when neither setting is there. Throws when only one of them is. */
export function resendSettings({ RESEND_API_KEY, EMAIL_FROM }: Env) {
  if (!RESEND_API_KEY && !EMAIL_FROM) return null;
  if (!RESEND_API_KEY) throw new Error("RESEND_API_KEY is not set");
  if (!EMAIL_FROM) throw new Error("EMAIL_FROM is not set");
  return { apiKey: RESEND_API_KEY, from: EMAIL_FROM };
}
