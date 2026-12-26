import type { ItemOrigin } from "../contracts/items";
import type { RunOutput } from "../engine/plan";
import { PermanentError } from "../node-format/errors";
import { asText, fieldOf, matchingItem } from "../references/resolve";
import { asOneText, type Reader, type Source } from "./reader";

const LONGEST_NAME = 200;

/**
 * What tells a run apart from the others of its workflow: the value that the
 * workflow chose, such as “2004”, or “2004 and 14 more” if the step gave several
 * items. A run of a split has the value of its own item. Null if there is none,
 * because then the run goes by its number.
 *
 * It asks the reader for the value now, and gives it once the reader has read.
 */
export function nameOf(
  { run, workflow: { runName } }: Source,
  outputs: ReadonlyMap<string, RunOutput>,
  reader: Reader,
): () => string | null {
  const output = runName && outputs.get(runName.stepId);
  if (!output || run.isNamed) return () => null;
  const { stepId, path } = runName;
  const { split, startStepId } = run;
  const isBeforeSplit =
    split?.trigger.stepId === stepId ||
    split?.earlierSteps.some((step) => step.stepId === stepId);
  const place =
    split && isBeforeSplit
      ? placeOf(stepId, [startStepId, split.itemIndex], outputs)
      : 0;
  if (place === null) return () => null;

  reader.wantStep(stepId, path);
  const others = isBeforeSplit ? 0 : output.origins.length - 1;
  return () => {
    const value = fieldOf(reader.itemsOf(stepId)[place], path);
    const text = asText(asOneText(value)).replace(/\s+/g, " ").trim();
    if (text === "") return null;
    const name = text.slice(0, LONGEST_NAME);
    return others > 0 ? `${name} and ${others} more` : name;
  };
}

function placeOf(
  stepId: string,
  item: ItemOrigin,
  outputs: ReadonlyMap<string, RunOutput>,
): number | null {
  try {
    return matchingItem(stepId, item, outputs);
  } catch (error) {
    // Nothing leads to one item of that step, or several do.
    if (error instanceof PermanentError) return null;
    throw error;
  }
}
