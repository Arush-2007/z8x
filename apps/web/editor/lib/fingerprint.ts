import type { WorkflowDraft } from "@z8x/core/contracts";

/**
 * A short text that is the same for equal drafts. Postgres gives the keys back in
 * another order, so they are sorted. It guards against mistakes, not attacks, and
 * must not wait: a page that closes has no time for `crypto.subtle`.
 */
export function fingerprint(draft: WorkflowDraft): string {
  const text = JSON.stringify(draft, withSortedKeys);
  // FNV-1a, twice with different starts.
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return [text.length, a >>> 0, b >>> 0]
    .map((part) => part.toString(36))
    .join("-");
}

const withSortedKeys = (_: string, value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
      )
    : value;
