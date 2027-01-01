import type { JsonObject, WorkflowStep } from "@z8x/core/contracts";
import type { DescribedSchema, NodeDescription } from "@z8x/core/node-format";
import { fieldOf, INPUTS } from "@z8x/core/references";
import { type GivenByStep, whyNotReferable } from "./given-fields";

/** A field that can be picked. */
export interface PickerField {
  label: string;
  /** With the step's name in front, such as `HTTP_REQUEST_1.body`. */
  path: string;
  /** What it held in a recent run. */
  example: string;
  /** Why it cannot be picked, or null. */
  blocked: string | null;
}

/** An earlier step, on the picker's first list. */
export interface PickerSource {
  key: string;
  label: string;
  /** The name of the node, unless the label says the same. */
  sublabel?: string;
  /** For its icon. */
  node: NodeDescription;
  fields: PickerField[];
  /** Whether a run has shown all that it gives. Until then, more is possible. */
  isComplete: boolean;
  /** Said below the fields, such as that the workflow has never run. */
  note: string | null;
}

export const written = (path: string): string => `@<${path}>@`;

/**
 * What the picker offers: for each earlier step, in the order they run, the
 * fields that its node promises and the ones that it really gave.
 *
 * @param given by step id. Undefined while it is being read, or when it cannot be
 */
export function pickerSources(
  earlierSteps: { step: WorkflowStep; node: NodeDescription }[],
  given: Record<string, GivenByStep> | undefined,
): PickerSource[] {
  return earlierSteps.flatMap(({ step, node }) => {
    const promised = promisedIn(node.output, step.settings);
    const fields = fieldsOf(promised, given?.[step.id]).map((field) => ({
      ...field,
      path: `${step.name}.${field.path}`,
      blocked: whyNotReferable(field.path),
    }));
    if (fields.length === 0) return [];
    return {
      key: step.id,
      label: step.name,
      sublabel: node.name === step.name ? undefined : node.name,
      node,
      fields,
      isComplete: given?.[step.id]?.isTooLarge === false,
      note: noteFor(step.id, given),
    };
  });
}

function noteFor(
  stepId: string,
  given: Record<string, GivenByStep> | undefined,
): string | null {
  if (!given) return null;
  if (!given[stepId]) return "Run the workflow once to see all fields.";
  return given[stepId].isTooLarge
    ? "The last output is too large to show here."
    : null;
}

type Offered = Omit<PickerField, "blocked">;

interface Promised {
  path: string;
  label: string;
}

/** Each promised field, followed by what was really found inside it. */
function fieldsOf(
  promised: Promised[],
  given: GivenByStep | undefined,
): Offered[] {
  const fields = new Map<string, Offered>();
  const titles = new Map(promised.map(({ path, label }) => [path, label]));
  const add = (path: string, label: string, example = "") => {
    if (fields.has(path)) return;
    fields.set(path, { path, label: titles.get(path) ?? label, example });
  };
  for (const { path, label } of promised) {
    const found = given?.fields.filter(
      (field) => field.path === path || field.path.startsWith(`${path}.`),
    );
    add(path, label, found?.find((field) => field.path === path)?.example);
    for (const { path: inner, name, example } of found ?? []) {
      add(inner, name, example);
    }
  }
  for (const { path, name, example } of given?.fields ?? []) {
    add(path, name, example);
  }
  return [...fields.values()];
}

/** What the node says that it gives. Some names stand in the step's settings. */
function promisedIn(
  { properties = {} }: DescribedSchema,
  settings: JsonObject,
  before = "",
): Promised[] {
  return Object.entries(properties).flatMap(([name, inner]) => {
    const path = `${before}${name}`;
    const names = inner.namesFrom ? fieldOf(settings, inner.namesFrom) : null;
    return [
      { path, label: inner.title ?? name },
      ...(Array.isArray(names) ? names : []).map((name) => ({
        path: `${path}.${name}`,
        label: String(name),
      })),
      ...promisedIn(inner, settings, `${path}.`),
    ];
  });
}

/** Like `orders.0.name`: the picker lists only the first entry of a list. */
const ofFirstEntry = (path: string): string =>
  path.replace(/\.\d+(?=\.|$)/g, ".0");

/**
 * Whether a reference finds nothing, as far as the editor can tell: its step does
 * not run before this one, or the step gives no such field. A field that only a
 * run can show counts as there until one has.
 *
 * @param path with the step's name in front
 */
export function isMissing(path: string, sources: PickerSource[]): boolean {
  const [step = ""] = path.split(".", 1);
  if (step === INPUTS) return false;
  const source = sources.find(({ label }) => label === step);
  if (!source) return true;
  if (path === step) return false;
  const wanted = ofFirstEntry(path);
  const isThere = source.fields.some(
    (field) => ofFirstEntry(field.path) === wanted,
  );
  return (
    !isThere &&
    (source.isComplete ||
      !source.fields.some((field) => wanted.startsWith(`${field.path}.`)))
  );
}

/** A step that is gone has only its id left, which says nothing to a person. */
const ID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** What a chip says: the step, and the last name of the path. */
export function stepAndField(
  path: string,
  sources: PickerSource[],
): { step: string; field: string } {
  const [step = ""] = path.split(".", 1);
  const field = sources
    .flatMap(({ fields }) => fields)
    .find((field) => field.path === path);
  return {
    step: ID.test(step) ? "Missing step" : step,
    field:
      field?.label ?? (path === step ? "" : (path.split(".").at(-1) ?? "")),
  };
}

/** “OG_Sheets.Job No” and “og_sheets.jobno” are the same. */
const normalized = (text: string): string =>
  text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/**
 * Narrows the picker to what the typed text can still become. It must be the
 * beginning of a path, because a person types a path from the front. A step
 * stays while any of its fields does, and shows only those.
 */
export function filterSources(
  sources: PickerSource[],
  query: string,
): PickerSource[] {
  if (query === "") return sources;
  const wanted = normalized(query);
  return sources.flatMap((source) => {
    const fields = source.fields.filter(({ path }) =>
      normalized(path).startsWith(wanted),
    );
    return fields.length > 0 ? [{ ...source, fields }] : [];
  });
}

/**
 * The field that fits a name best, for filling in columns by their names. The
 * same name comes first, wherever it is. A name inside another one counts only
 * after that, or “Name” would get “Sender first name” from the trigger.
 */
export function fieldNamed(
  sources: PickerSource[],
  name: string,
): PickerField | undefined {
  const wanted = normalized(name);
  if (wanted === "") return undefined;
  const fields = sources
    .flatMap(({ fields }) => fields)
    .filter(({ blocked }) => blocked === null)
    .map((field) => ({ field, label: normalized(field.label) }))
    .filter(({ label }) => label !== "");
  const found =
    fields.find(({ label }) => label === wanted) ??
    fields.find(
      ({ label }) => label.includes(wanted) || wanted.includes(label),
    );
  return found?.field;
}
