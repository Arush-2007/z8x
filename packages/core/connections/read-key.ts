import { limits } from "../limits";
import type { KeyWay } from "./logins";

/**
 * Reads what a person typed or pasted for a key. Returns the secrets to save, or
 * what is wrong, by the name of the field.
 */
export function readKey(
  way: KeyWay,
  typed: Record<string, unknown>,
): { secrets: Record<string, string> } | { problems: Record<string, string> } {
  const secrets: Record<string, string> = { kind: way.id };
  const problems: Record<string, string> = {};
  for (const { name, title, keepsSpaces, must } of way.fields) {
    const value = String(typed[name] ?? "");
    const text = keepsSpaces ? value : value.trim();
    secrets[name] = text;
    if (text === "") {
      problems[name] = `${title} is required`;
    } else if (text.length > limits.charactersPerSecret) {
      problems[name] =
        `It can have at most ${limits.charactersPerSecret} characters`;
    } else if (must && !must.match.test(text)) {
      problems[name] = must.problem;
    }
  }
  return Object.keys(problems).length > 0 ? { problems } : { secrets };
}
