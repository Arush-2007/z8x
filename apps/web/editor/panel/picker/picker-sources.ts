import type { JsonObject, WorkflowStep } from "@z8x/core/contracts";
import type { DescribedSchema, NodeDescription } from "@z8x/core/node-format";
import {
  INPUTS,
  isSet,
  namesGivenIn,
  referencesIn,
  valueHeld,
} from "@z8x/core/references";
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
  /** The same path with the title that people read, if its name is an id. */
  readPath?: string;
  /** The names in it are all known, so it holds no other one. */
  isClosed?: boolean;
  /** Whether it may hold more than is listed, because that was too much. */
  isOpen?: boolean;
}

/** An earlier step, on the picker's first list. */
export interface PickerSource {
  key: string;
  label: string;
  /** What the step does, such as “Find Rows”, or else the name of the node. */
  title: string;
  /** The same, unless the label says it. */
  sublabel?: string;
  /** For its icon. */
  node: NodeDescription;
  fields: PickerField[];
  /** Those that were deleted in the app. Nobody can pick them any more. */
  gone: Pick<PickerField, "path" | "label">[];
  /** Whether a run has shown all that it gives. Until then, more is possible. */
  isComplete: boolean;
  /** Whether it gave more fields of its own than are listed. */
  isCut?: boolean;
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
    const withStep = (path: string) => `${step.name}.${path}`;
    const promised = promisedIn(node.output, node.input, step.settings);
    const fields = fieldsOf(promised, step, node, given?.[step.id]).map(
      ({ readPath, ...field }) => ({
        ...field,
        path: withStep(field.path),
        blocked: whyNotReferable(field.path),
        ...(readPath && { readPath: withStep(readPath) }),
      }),
    );
    if (fields.length === 0) return [];
    const title = actionOf(node.input, step.settings) ?? node.name;
    return {
      key: step.id,
      label: step.name,
      title,
      sublabel: title === step.name ? undefined : title,
      node,
      fields,
      gone: promised.flatMap(({ path, label, isGone }) =>
        isGone ? [{ path: withStep(path), label }] : [],
      ),
      isComplete: given?.[step.id]?.isTooLarge === false,
      isCut: given?.[step.id]?.isCut,
      note: noteFor(step.id, given),
    };
  });
}

/** What a step does, for a node that shows this in the title of its panel. */
function actionOf(
  input: DescribedSchema,
  settings: JsonObject,
): string | undefined {
  for (const [name, { field }] of Object.entries(input.properties ?? {})) {
    if (field?.kind === "choice" && field.look === "title") {
      return field.names[String(valueHeld(name, input, settings))];
    }
  }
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
  readPath?: string;
  isGone?: boolean;
  isClosed?: boolean;
}

/** Each promised field, followed by what was really found inside it. */
function fieldsOf(
  all: Promised[],
  { settings }: WorkflowStep,
  { input, output }: NodeDescription,
  given: GivenByStep | undefined,
): Offered[] {
  const promised = all.filter(({ isGone }) => !isGone);
  const isIn = (path: string, outer: string) => path.startsWith(`${outer}.`);
  /** Whether it is promised inside `record`, or stands inside one that is. */
  const isKnownIn = (path: string, record: string) =>
    promised.some(
      (one) =>
        isIn(one.path, record) && (one.path === path || isIn(path, one.path)),
    );
  const closed = promised.filter(({ isClosed }) => isClosed);
  const titleLists = Object.values(output.properties ?? {}).flatMap(
    ({ titlesIn }) => titlesIn ?? [],
  );
  const isOffered = (path: string) => {
    if (titleLists.some((list) => path === list || isIn(path, list))) {
      return false;
    }
    const around = closed.find((record) => isIn(path, record.path));
    if (around && !isKnownIn(path, around.path)) return false;
    const { offeredWhen } = output.properties?.[path] ?? {};
    return !offeredWhen || isSet(offeredWhen, input, settings);
  };
  const fields = new Map<string, Offered>();
  const titles = new Map(promised.map(({ path, label }) => [path, label]));
  const add = (
    { path, label, ...more }: Promised,
    example = "",
    isOpen = false,
  ) => {
    if (fields.has(path) || !isOffered(path)) return;
    fields.set(path, {
      path,
      label: titles.get(path) ?? label,
      example,
      ...more,
      ...(isOpen ? { isOpen } : {}),
    });
  };
  for (const field of promised) {
    const { path } = field;
    const found = given?.fields.filter(
      (field) => field.path === path || field.path.startsWith(`${path}.`),
    );
    const own = found?.find((field) => field.path === path);
    add(field, own?.example, own ? own.isOpen : given?.isCut);
    for (const { path: inner, name, example, isOpen } of found ?? []) {
      // The others have a turn of their own, because Postgres mixes up the order.
      if (!isKnownIn(inner, path))
        add({ path: inner, label: name }, example, isOpen);
    }
  }
  for (const { path, name, example, isOpen } of given?.fields ?? []) {
    add({ path, label: name }, example, isOpen);
  }
  return [...fields.values()];
}

/** What the node says that it gives. Some names stand in the step's settings. */
function promisedIn(
  { properties = {} }: DescribedSchema,
  input: DescribedSchema,
  settings: JsonObject,
  before = "",
): Promised[] {
  return Object.entries(properties).flatMap(([name, inner]) => {
    const path = `${before}${name}`;
    const names = namesGivenIn(inner, input, settings);
    // A record of ids has no others: the app told all of them.
    const isClosed = inner.titlesIn !== undefined && names.length > 0;
    return [
      {
        path,
        label: inner.title ?? name,
        ...(isClosed ? { isClosed } : {}),
      },
      ...names.map(({ name, title, isGone }) => ({
        path: `${path}.${name}`,
        label: title,
        ...(title === name ? {} : { readPath: `${path}.${title}` }),
        ...(isGone ? { isGone } : {}),
      })),
      ...promisedIn(inner, input, settings, `${path}.`),
    ];
  });
}

/** Like `orders.0.name`: the picker lists only the first entry of a list. */
const ofFirstEntry = (path: string): string =>
  path.replace(/\.\d+(?=\.|$)/g, ".0");

/** Whether it goes into an entry of a list that is not listed, such as `orders.2`. */
const isInLaterEntry = (path: string, { fields }: PickerSource): boolean =>
  [...path.matchAll(/\.[1-9]\d*(?=\.)/g)].some(({ index }) => {
    const first = `${ofFirstEntry(path.slice(0, index))}.0`;
    return fields.some((field) => field.path === first);
  });

/**
 * Whether a reference finds nothing, as far as the editor can tell: its step does
 * not run before this one, or the step gives no such field. A field that only a
 * run can show counts as there until one has, and so does one that may be among
 * those that are not listed.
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
  if (source.fields.some((field) => ofFirstEntry(field.path) === wanted)) {
    return false;
  }
  const around = source.fields.filter((field) =>
    wanted.startsWith(`${field.path}.`),
  );
  if (around.length === 0) return !source.isCut;
  if (around.at(-1)?.isClosed) return true;
  return (
    source.isComplete &&
    !around.some(({ isOpen }) => isOpen) &&
    !isInLaterEntry(path, source)
  );
}

/** What to say about the fields in a text that were deleted in the app. */
export function goneIn(text: string, sources: PickerSource[]): string[] {
  const gone = sources.flatMap((source) =>
    source.gone.map((field) => ({ ...field, step: source.label })),
  );
  if (gone.length === 0) return [];
  const used = new Set(
    referencesIn(text).map(({ stepId, path }) => `${stepId}.${path}`),
  );
  return gone.flatMap(({ path, label, step }) =>
    used.has(path)
      ? [`“${label}” no longer exists in ${step}. Choose another field.`]
      : [],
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
    .flatMap(({ fields, gone }) => [...fields, ...gone])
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
    const fields = source.fields.filter(({ path, readPath = path }) =>
      [path, readPath].some((one) => normalized(one).startsWith(wanted)),
    );
    return fields.length > 0 ? [{ ...source, fields }] : [];
  });
}

/** Whether two names differ only in capitals, spaces and signs. */
export const isSameName = (a: string, b: string): boolean =>
  normalized(a) !== "" && normalized(a) === normalized(b);

/** The fields that hold one value each, and not what stands around others. */
export const singleFields = ({ fields }: PickerSource): PickerField[] =>
  fields.filter(
    ({ path, blocked }) =>
      blocked === null &&
      !fields.some((other) => other.path.startsWith(`${path}.`)),
  );
