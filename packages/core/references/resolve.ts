import {
  ANSWER_LOST,
  type ItemOrigin,
  type ItemOrigins,
} from "../contracts/items";
import type { Json, JsonObject } from "../contracts/json";
import type { AnyNode } from "../node-format/define-node";
import { PermanentError } from "../node-format/errors";
import { INPUTS, type Reference, replaceReferences } from "./reference";

/** What an earlier step gave, held in memory while the run goes on. */
export interface StepOutput {
  items: readonly JsonObject[];
  origins: ItemOrigins;
}

export interface ReferenceSource {
  outputs: ReadonlyMap<string, StepOutput>;
  /** The values of the workflow's own inputs, by name. */
  inputs: Readonly<Record<string, Json>>;
}

/**
 * Fills in every reference in a step's settings for one of its items, except in
 * the settings that its node never wants filled in.
 *
 * A filled-in value is always text: a missing field becomes empty, and a list or
 * an object becomes JSON. So a node reads a number with `z.coerce.number()`. A
 * value is never searched for references again, so data cannot smuggle one in.
 *
 * @param item where the item is: the step it comes from, and its place there
 */
export function resolveSettings(
  node: Pick<AnyNode, "neverFilled">,
  settings: JsonObject,
  item: ItemOrigin,
  source: ReferenceSource,
): JsonObject {
  return Object.fromEntries(
    Object.entries(settings).map(([name, value]) => [
      name,
      node.neverFilled?.includes(name) ? value : fillIn(value, item, source),
    ]),
  );
}

function fillIn(value: Json, item: ItemOrigin, source: ReferenceSource): Json {
  if (typeof value === "string") {
    return replaceReferences(value, (reference) =>
      asText(referencedValue(reference, item, source)),
    );
  }
  if (Array.isArray(value)) {
    return value.map((inner) => fillIn(inner, item, source));
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        fillIn(inner, item, source),
      ]),
    );
  }
  return value;
}

function referencedValue(
  { stepId, path }: Reference,
  item: ItemOrigin,
  { outputs, inputs }: ReferenceSource,
): unknown {
  if (stepId === INPUTS) return fieldOf(inputs, path);
  const index = matchingItem(stepId, item, outputs);
  const found = outputs.get(stepId)?.items[index];
  if (found && Object.hasOwn(found, ANSWER_LOST)) {
    throw new PermanentError(
      `This needs ${path === "" ? "the answer" : `“${path}”`} of the step “${stepId}”. A person said that it arrived, but what the app answered is not known`,
    );
  }
  return fieldOf(found, path);
}

/**
 * Finds which item of an earlier step a later item came from, by following
 * origins back. A step that gave one item matches every item.
 */
export function matchingItem(
  stepId: string,
  item: ItemOrigin,
  outputs: ReadonlyMap<string, StepOutput>,
): number {
  // Origins count every item, even when only a sample of the items was kept.
  if (outputs.get(stepId)?.origins.length === 1) return 0;

  const found = new Set<number>();
  const seen = new Set<string>();
  const toFollow: ItemOrigin[] = [item];
  for (let next = toFollow.pop(); next; next = toFollow.pop()) {
    const [fromStep, index] = next;
    if (fromStep === stepId) {
      found.add(index);
      continue;
    }
    const key = `${fromStep}.${index}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const origin of outputs.get(fromStep)?.origins[index] ?? []) {
      toFollow.push(origin);
    }
  }

  const [index] = found;
  if (index === undefined) {
    throw new PermanentError(
      `The step “${stepId}” gave nothing that leads to this item`,
    );
  }
  if (found.size > 1) {
    throw new PermanentError(
      `This item was made from ${found.size} items of the step “${stepId}”, so there is no single one to use`,
    );
  }
  return index;
}

/**
 * Reads a field by its path. Names may contain dots, such as a sheet's column
 * “S. No.”, so the longest name that exists is used at each level.
 */
export function fieldOf(value: unknown, path: string): unknown {
  if (path === "") return value;
  if (value === null || typeof value !== "object") return undefined;
  for (let end = path.length; end > 0; end = path.lastIndexOf(".", end - 1)) {
    const name = path.slice(0, end);
    if (Object.hasOwn(value, name)) {
      return fieldOf(
        (value as Record<string, unknown>)[name],
        path.slice(end + 1),
      );
    }
  }
  return undefined;
}

/** The text that stands for a value inside a longer text. */
export function asText(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
