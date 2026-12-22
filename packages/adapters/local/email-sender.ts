import type { Email, EmailSender } from "@z8x/core/contracts";

/** Sends nothing. It keeps each email for tests, and can also show it. */
export function keepingEmailSender(
  show: (text: string) => void = () => {},
): EmailSender & { kept: Email[] } {
  const kept: Email[] = [];
  return {
    kept,
    async send(email) {
      // Like the real service, it takes the same one only once.
      if (kept.some(({ id }) => id === email.id)) return;
      kept.push(email);
      show(`Email to ${email.to}: ${email.subject}\n\n${email.text}`);
    },
  };
}
