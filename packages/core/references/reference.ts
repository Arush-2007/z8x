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

/** Replaces every reference in a text. `written` is the reference as it stands there. */
export function replaceReferences(
  text: string,
  replacement: (reference: Reference, written: string) => string,
): string {
  return text.replace(REFERENCE, (written, inside: string) =>
    replacement(parse(inside), written),
  );
}

/** Every text in a step's settings, with its place, such as `cases.0.value`. */
export function textsIn(
  settings: unknown,
  place = "",
): { place: string; text: string }[] {
  if (typeof settings === "string") return [{ place, text: settings }];
  if (settings === null || typeof settings !== "object") return [];
  return Object.entries(settings).flatMap(([key, value]) =>
    textsIn(value, place === "" ? key : `${place}.${key}`),
  );
}

/** Finds every reference in a step's settings, however deep. */
export function referencesIn(settings: unknown): Reference[] {
  return textsIn(settings).flatMap(({ text }) =>
    [...text.matchAll(REFERENCE)].map(([, inside = ""]) => parse(inside)),
  );
}

/** The same text with step names instead of ids, for people to read. */
export function withStepNames(
  text: string,
  nameOf: (stepId: string) => string | undefined,
): string {
  return replaceReferences(text, ({ stepId, path }) =>
    writeReference({ stepId: nameOf(stepId) ?? stepId, path }),
  );
}

/**
 * The opposite: the same text with step ids instead of names, for saving. A name
 * that no step has stays as it was typed, and the check of the draft reports it.
 */
export function withStepIds(
  text: string,
  idOf: (stepName: string) => string | undefined,
): string {
  return replaceReferences(text, ({ stepId: name, path }, written) => {
    const stepId = name === INPUTS ? undefined : idOf(name);
    return stepId === undefined ? written : writeReference({ stepId, path });
  });
}

/** The reference as it stands in a text. */
export const writeReference = ({ stepId, path }: Reference): string =>
  path === "" ? `@<${stepId}>@` : `@<${stepId}.${path}>@`;

function parse(inside: string): Reference {
  const text = inside.trim();
  const dot = text.indexOf(".");
  return dot === -1
    ? { stepId: text, path: "" }
    : { stepId: text.slice(0, dot).trim(), path: text.slice(dot + 1).trim() };
}
