/**
 * JSON that Postgres accepts. It refuses two things that JavaScript allows in a
 * text: the character U+0000 and half of an emoji. One of them in a customer's
 * data would make every save of the run fail, so they are left out.
 */
export function toPostgresJson(value: unknown): string {
  const text = JSON.stringify(value);
  // Almost always true, and much faster than looking at every value.
  if (!/\\u(0000|d[89a-f])/i.test(text)) return text;
  return JSON.stringify(cleaned(JSON.parse(text)));
}

function cleaned(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replaceAll("\0", "").toWellFormed();
  }
  if (Array.isArray(value)) return value.map(cleaned);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        cleaned(key) as string,
        cleaned(inner),
      ]),
    );
  }
  return value;
}
