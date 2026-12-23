/** The words of an email, once as plain text and once as a web page. */
export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

export interface Email extends EmailContent {
  /** A second email with the same id, within a day, is not delivered again. */
  id: string;
  to: string;
}

/** Hands an email to the service that delivers it. */
export interface EmailSender {
  /**
   * Throws a `PermanentError` when the service will never take this email, such
   * as for an address that cannot exist. After any other error it is tried again
   * with the same id, so a try whose answer was lost does no harm.
   */
  send(email: Email): Promise<void>;
}
