/**
 * The one grammar for references: `@<step.field>@`. The first part is the
 * step's permanent id, or `inputs` for the workflow's own inputs. The rest is
 * the path of a field in that step's output.
 */
const REFERENCE = /@<([^<>]*)>@/g;

/** The first part of a reference to one of the workflow's own inputs. */
export const INPUTS = "inputs";

export interface Reference {
  stepId: string;
  /** Empty for the whole item. */
  path: string;
}

/** Replaces every reference in a text. */
export function replaceReferences(
  text: string,
  replacement: (reference: Reference) => string,
): string {
  return text.replace(REFERENCE, (_whole, inside: string) =>
    replacement(parse(inside)),
  );
}

/** Finds every reference in a step's settings, however deep. */
export function referencesIn(settings: unknown): Reference[] {
  if (typeof settings === "string") {
    return [...settings.matchAll(REFERENCE)].map(([, inside = ""]) =>
      parse(inside),
    );
  }
  if (settings !== null && typeof settings === "object") {
    return Object.values(settings).flatMap(referencesIn);
  }
  return [];
}

/** The same text with step names instead of ids, for people to read. */
export function withStepNames(
  text: string,
  nameOf: (stepId: string) => string | undefined,
): string {
  return replaceReferences(text, ({ stepId, path }) => {
    const name = nameOf(stepId) ?? stepId;
    return path === "" ? `@<${name}>@` : `@<${name}.${path}>@`;
  });
}

function parse(inside: string): Reference {
  const text = inside.trim();
  const dot = text.indexOf(".");
  return dot === -1
    ? { stepId: text, path: "" }
    : { stepId: text.slice(0, dot).trim(), path: text.slice(dot + 1).trim() };
}
