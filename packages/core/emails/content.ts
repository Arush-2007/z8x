import type { EmailContent } from "../contracts/email-sender";

const LONGEST_SUBJECT = 150;

/**
 * The one layout of all emails: a heading, some lines, one button, and a small
 * line below. Every text is shown as it is, also if it looks like HTML.
 */
export function emailContent({
  subject,
  heading,
  lines,
  button,
  footer,
}: {
  subject: string;
  heading: string;
  lines: string[];
  button: { label: string; url: string };
  footer: string;
}): EmailContent {
  const paragraphs = lines
    .map(
      (line) =>
        `<p style="color: #555; line-height: 1.5; overflow-wrap: anywhere;">${escaped(line)}</p>`,
    )
    .join("\n      ");
  return {
    subject: oneLine(subject),
    text: [
      heading,
      ...lines,
      `${button.label}: ${button.url}`,
      footer,
      "",
    ].join("\n\n"),
    html: `
    <div style="font-family: system-ui, sans-serif; max-width: 480px; margin: 0 auto;">
      <h2 style="margin-bottom: 8px; overflow-wrap: anywhere;">${escaped(heading)}</h2>
      ${paragraphs}
      <p style="margin: 24px 0;">
        <a href="${escaped(button.url)}" style="background: #111; color: #fff; padding: 10px 20px; border-radius: 8px; text-decoration: none; display: inline-block;">
          ${escaped(button.label)}
        </a>
      </p>
      <p style="color: #888; font-size: 13px; line-height: 1.5;">${escaped(footer)}</p>
    </div>
  `,
  };
}

/** A name may hold line breaks, and a subject may not. */
function oneLine(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > LONGEST_SUBJECT
    ? `${line.slice(0, LONGEST_SUBJECT - 1).toWellFormed()}…`
    : line;
}

const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escaped = (text: string) =>
  text.replace(/[&<>"']/g, (character) => entities[character] ?? "");
