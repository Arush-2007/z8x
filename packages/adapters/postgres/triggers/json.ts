import type { Json } from "@z8x/core/contracts";

/**
 * JSON for a `jsonb` column. Postgres refuses a zero character and half of an
 * emoji, and a webhook may hold either, so those are taken out first.
 */
export function jsonFor(value: Json | object): string {
  return JSON.stringify(value, (_key, inner) => {
    if (typeof inner === "string") return savable(inner);
    if (inner === null || typeof inner !== "object" || Array.isArray(inner)) {
      return inner;
    }
    const entries = Object.entries(inner);
    return entries.every(([key]) => key === savable(key))
      ? inner
      : Object.fromEntries(
          entries.map(([key, field]) => [savable(key), field]),
        );
  });
}

function savable(text: string): string {
  return text.replaceAll("\0", "").toWellFormed();
}
