import type { HttpRequest } from "@z8x/core/contracts";

/**
 * What a redirect asks for, as browsers read it.
 *
 * - `fetchesResult`: the thing is done, and a GET fetches its result. A 303
 *   always means this, and a 301 or 302 only after a POST. Otherwise nothing is
 *   done yet, and the same request goes to the new address.
 * - `keepsHeaders`: the new address belongs to the same app, so it may receive
 *   the headers that can hold a secret.
 */
export function redirectRules(
  method: HttpRequest["method"],
  status: number,
  from: URL,
  to: URL,
): { fetchesResult: boolean; keepsHeaders: boolean } {
  // The app only asks for a secure connection.
  const isUpgrade =
    from.protocol === "http:" &&
    to.protocol === "https:" &&
    from.hostname === to.hostname &&
    from.port === "" &&
    to.port === "";
  const isSamePage = from.pathname === to.pathname && from.search === to.search;
  const isPostDone =
    method === "POST" &&
    [301, 302].includes(status) &&
    !(isUpgrade && isSamePage);

  return {
    fetchesResult: method !== "GET" && (status === 303 || isPostDone),
    keepsHeaders: from.origin === to.origin || isUpgrade,
  };
}
