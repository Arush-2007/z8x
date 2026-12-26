import type { JsonObject } from "@z8x/core/contracts";
import { asText, fieldOf, referencesIn } from "@z8x/core/references";

/** A field that a step really gave in one of its latest runs. */
export interface GivenField {
  /** Its path in the step's output, such as `responses.Phone no.`. */
  path: string;
  /** Its own name, the last part of the path. */
  name: string;
  /** What it held, on one line. Of a long text only the beginning. */
  example: string;
}

/** What the picker gets for each step that ran lately. */
export interface GivenByStep {
  fields: GivenField[];
  isTooLarge: boolean;
}

/** It is only an example. The page of the run has all of it. */
const LONGEST_EXAMPLE = 500;
const DEEPEST = 6;
const MOST_FIELDS = 300;

/** Finds every field in what a step gave. The first item is the newest. */
export function fieldsIn(items: JsonObject[]): GivenField[] {
  const found = new Map<string, GivenField>();
  for (const item of items) {
    const collect = (value: unknown, path: string, depth: number) => {
      if (value === null || typeof value !== "object" || depth > DEEPEST)
        return;
      // The items of a list look alike, so the first one stands for them all.
      const entries = Object.entries(value).slice(
        0,
        Array.isArray(value) ? 1 : undefined,
      );
      for (const [name, inner] of entries) {
        if (name === "") continue;
        const own = path === "" ? name : `${path}.${name}`;
        const known = found.get(own);
        if (!known && found.size >= MOST_FIELDS) return;
        // Read as a run reads it, because names may hold dots.
        const example = known?.example || shorten(asText(fieldOf(item, own)));
        found.set(own, { path: own, name, example });
        collect(inner, own, depth + 1);
      }
    };
    collect(item, "", 1);
  }
  return [...found.values()];
}

function shorten(text: string): string {
  const line = text
    .slice(0, 2 * LONGEST_EXAMPLE)
    .replace(/\s+/g, " ")
    .trim();
  return line.length > LONGEST_EXAMPLE
    ? `${line.slice(0, LONGEST_EXAMPLE)}…`
    : line;
}

/** Why no reference can hold this path. Null when one can. */
export function whyNotReferable(path: string): string | null {
  if (/[<>]/.test(path)) return "A name with < or > cannot be used.";
  // Every field on a page turns this kind of line break into another.
  if (path.includes("\r")) return "This name cannot be used.";
  const [reference] = referencesIn(`@<step.${path}>@`);
  return reference?.path === path
    ? null
    : "A name that begins or ends with a space cannot be used.";
}
