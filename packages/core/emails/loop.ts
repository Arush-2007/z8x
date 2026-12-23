import type { Email, EmailSender } from "../contracts/email-sender";
import type { EmailStore } from "../contracts/email-store";
import type { Loop } from "../contracts/loop";
import { BusyError, PermanentError } from "../node-format/errors";
import { messageOf } from "../triggers/message";
import { repeat } from "../triggers/repeat";
import { within } from "../triggers/timeout";
import { newsEmail } from "./news";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

const EVERY = { send: SECOND, news: 10 * SECOND, removeOld: 60 * MINUTE };
const AT_ONCE = 5;
const LONGEST_SEND_MS = 20 * SECOND;
/** Longer than sending may take, so no other worker sends it meanwhile. */
const CLAIM_MS = MINUTE;
const FIRST_RETRY_MS = 5 * SECOND;
const LONGEST_RETRY_MS = 30 * MINUTE;

/**
 * Writes emails about what went wrong, and sends every email that waits. Several
 * workers may do this at once.
 */
export function startEmailLoop({
  emails,
  emailSender,
  appUrl,
  every = EVERY,
}: {
  emails: EmailStore;
  emailSender: EmailSender;
  /** Where people open the web app. The links lead there. */
  appUrl: string;
  every?: typeof EVERY;
}): Loop {
  const jobs = [
    repeat(every.news, "look for news to email", () =>
      emails.saveNews((news) => newsEmail(news, appUrl)),
    ),
    repeat(every.send, "send emails", () => sendAll(emails, emailSender)),
    repeat(every.removeOld, "remove old emails", () => emails.removeOld()),
  ];
  return {
    finished: Promise.all(jobs.map((job) => job.finished)).then(() => {}),
    stop() {
      for (const job of jobs) job.stop();
    },
  };
}

/** A few at a time, so that a stopping worker is done soon. */
async function sendAll(emails: EmailStore, sender: EmailSender): Promise<void> {
  const due = await emails.claimEmails({
    atMost: AT_ONCE,
    claimForMs: CLAIM_MS,
  });
  await Promise.all(due.map((email) => sendOne(email, emails, sender)));
}

async function sendOne(
  { tries, ...email }: Email & { tries: number },
  emails: EmailStore,
  sender: EmailSender,
): Promise<void> {
  try {
    await within(LONGEST_SEND_MS, sender.send(email));
  } catch (error) {
    // Any other error may pass, such as a connection that was refused.
    const isOver = error instanceof PermanentError;
    // Without the address or the text, which are nobody else's business.
    console.error(
      `Email ${email.id} was not sent${isOver ? " and is given up" : ""}:`,
      messageOf(error),
    );
    const growing = Math.min(
      FIRST_RETRY_MS * 2 ** (tries - 1),
      LONGEST_RETRY_MS,
    );
    const asked = error instanceof BusyError ? error.retryAfterMs : 0;
    await emails.emailFailed(email.id, {
      error: messageOf(error),
      retryInMs: isOver ? null : Math.max(growing, asked),
    });
    return;
  }
  await emails.emailSent(email.id);
}
