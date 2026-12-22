import type { WorkflowStep } from "@z8x/core/contracts";
import type { DescribedSchema, NodeDescription } from "@z8x/core/node-format";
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
    const fields = fieldsOf(node.output, given?.[step.id]).map((field) => ({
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

/** Each promised field, followed by what was really found inside it. */
function fieldsOf(
  output: DescribedSchema,
  given: GivenByStep | undefined,
): Offered[] {
  const fields = new Map<string, Offered>();
  const promised = promisedIn(output);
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

function promisedIn(
  { properties = {} }: DescribedSchema,
  before = "",
): { path: string; label: string }[] {
  return Object.entries(properties).flatMap(([name, inner]) => {
    const path = `${before}${name}`;
    return [
      { path, label: inner.title ?? name },
      ...promisedIn(inner, `${path}.`),
    ];
  });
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
