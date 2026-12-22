import type { Connection } from "../contracts/connection-store";
import { PermanentError } from "../node-format/errors";
import { WEB_LOGIN } from "./logins";

export interface LoginHeader {
  name: string;
  value: string;
  /** Every form of the secret that an answer might repeat, the longest first. */
  secrets: string[];
}

/**
 * The header that a saved login for any web address adds to a request, or null
 * for the login of an app, whose node adds it itself.
 */
export function loginHeader({ app, secrets }: Connection): LoginHeader | null {
  if (app !== WEB_LOGIN) return null;
  const { kind, token = "", username = "", password = "" } = secrets;
  switch (kind) {
    case "bearer":
      return {
        name: "authorization",
        value: `Bearer ${token}`,
        secrets: [token],
      };
    case "basic": {
      const value = basic(username, password);
      return {
        name: "authorization",
        value,
        secrets: [value.replace("Basic ", ""), password],
      };
    }
    case "header": {
      const { header = "", value = "" } = secrets;
      // People often write a word before the key, such as “Token abc”.
      const key = value.split(" ").at(-1) ?? "";
      return { name: header, value, secrets: [value, key] };
    }
    default:
      throw new PermanentError("This connection is damaged. Connect it again.");
  }
}

/** A name and password as a header holds them. `btoa` takes only bytes. */
export const basic = (name: string, password: string): string =>
  `Basic ${btoa(
    String.fromCharCode(...new TextEncoder().encode(`${name}:${password}`)),
  )}`;
