import type { Json, JsonObject } from "@z8x/core/contracts";
import { PermanentError } from "@z8x/core/node-format";

/**
 * Turns the listed fields of a body into numbers. A field inside another is
 * written with a dot, such as `order.amount` or `items.0.price`.
 */
export function withNumbers(body: Json, fields: string[]): Json {
  const changed = structuredClone(body);
  for (const field of fields) {
    const names = field.split(".");
    const last = names.pop() ?? "";
    let holder: Json | undefined = changed;
    for (const name of names) holder = partOf(holder, name);
    const value = partOf(holder, last);
    if (value === undefined) {
      throw new PermanentError(`The body has no field “${field}”`);
    }
    // A list is changed by its places, as an object is by its names.
    (holder as JsonObject)[last] = numberFrom(field, value);
  }
  return changed;
}

function partOf(whole: Json | undefined, name: string): Json | undefined {
  return whole !== null &&
    typeof whole === "object" &&
    Object.hasOwn(whole, name)
    ? (whole as JsonObject)[name]
    : undefined;
}

function numberFrom(field: string, value: Json): number {
  if (typeof value === "number") return value;
  const text = typeof value === "string" ? value.trim() : JSON.stringify(value);
  const number = Number(text);
  if (!/^-?\d+(\.\d+)?$/.test(text) || !Number.isFinite(number)) {
    throw new PermanentError(
      `The field “${field}” must be a plain number, such as 1200.50, but it is “${text.slice(0, 100)}”`,
    );
  }
  // A long id would silently become another one.
  if (Number.isInteger(number) && !Number.isSafeInteger(number)) {
    throw new PermanentError(
      `The field “${field}” is too long to send as a number. Send it as text`,
    );
  }
  return number;
}
