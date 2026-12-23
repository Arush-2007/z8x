import {
  arrivedAt,
  type RowData,
  type RowPlace,
  type RunScope,
  type RunTrail,
  readRowData,
  readRunTrail,
  readTriggerData,
  withNames,
} from "@z8x/adapters/postgres";
import {
  ANSWER_LOST,
  type ItemOrigin,
  type Json,
  type JsonObject,
  WHOLE_STEP,
  type WorkflowStep,
} from "@z8x/core/contracts";
import { planRun } from "@z8x/core/engine";
import {
  type DescribedSchema,
  describeNodes,
  type NodeDescription,
} from "@z8x/core/node-format";
import {
  fieldOf,
  INPUTS,
  matchingItem,
  type Reference,
  referencesIn,
} from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { database } from "../database";

/** Some of the items, as a table with one column for each field. */
export interface Items {
  columns: string[];
  rows: Json[][];
  /** The same items with every field, for Raw. */
  raw: Json[];
  /** How many there are. More than `rows` when only the first are shown. */
  count: number;
  /** How many of the rows are empty, because nobody knows what the app answered. */
  unknown: number;
}

/** The values that a step used from one earlier step. */
export interface Source extends Items {
  name: string;
}

/** One item that was sent on its own and failed, or that a person must judge. */
export interface SentItem {
  itemIndex: number;
  error: string;
  settings: Items | null;
  /** The earlier values that it was made of, when its settings were not saved. */
  sources: Source[];
}

/** What a step got and gave, for the page of a run. */
export interface StepData {
  /** `isPart`: a split made the run, and `output` is the item it goes on with. */
  input:
    | { kind: "start"; isPart: boolean }
    /** The exact settings of a failed step. */
    | { kind: "settings"; settings: Items }
    | { kind: "sources"; sources: Source[] };
  output: Items | "too-large" | "answer-lost" | null;
  failed: SentItem[];
  failedCount: number;
  unsure: SentItem[];
}

/** What was read, by step and item. `trigger` is null when it is too large. */
interface DataRead {
  rows: Map<string, RowData>;
  trigger: JsonObject[] | null;
}

const keyOf = ({ stepId, itemIndex }: RowPlace) => `${stepId} ${itemIndex}`;

const TOO_LARGE = Symbol("too large");
const ITEMS_SHOWN = 20;
const MOST_BYTES = 256 * 1024;

const descriptions = new Map<string, NodeDescription>(
  describeNodes(nodes).map((node) => [`${node.type}@${node.version}`, node]),
);
const describe = ({ type, version }: WorkflowStep) =>
  descriptions.get(`${type}@${version}`);

/** Null if the workspace has no such run, or the run no such step. */
export async function readStepData(
  scope: RunScope,
  stepId: string,
): Promise<StepData | null> {
  const trail = await readRunTrail(database(), scope);
  const step = trail?.plan.find(({ step }) => step.id === stepId)?.step;
  if (!trail || !step) return null;

  if (stepId === trail.startStepId) {
    const items = await readTriggerData(database(), scope, MOST_BYTES);
    return {
      input: { kind: "start", isPart: stepId !== trail.triggerStepId },
      output:
        items === null
          ? "too-large"
          : byField(items, items.length, describe(step)?.output),
      failed: [],
      failedCount: 0,
      unsure: [],
    };
  }
  return stepDataOf(trail, step, {
    rows: (places) => readRowData(database(), scope, places),
    trigger: () =>
      readTriggerData(database(), scope, MOST_BYTES, { ofTrigger: true }),
  });
}

/** Where the data comes from, once it is known which of it is needed. */
interface Reader {
  rows(places: RowPlace[]): Promise<RowData[]>;
  trigger(): Promise<JsonObject[] | null>;
}

export async function stepDataOf(
  trail: RunTrail,
  step: WorkflowStep,
  reader: Reader,
): Promise<StepData> {
  const rows = trail.rows.get(step.id) ?? [];
  const whole = rows.find(({ itemIndex }) => itemIndex === WHOLE_STEP);
  const sent = rows.filter(({ itemIndex }) => itemIndex !== WHOLE_STEP);
  const failed = sent.filter(({ status }) => status === "failed");
  const unsure = sent.filter(
    ({ status, error }) => status === "waiting" && error?.kind === "unknown",
  );
  const succeeded = sent.filter(({ status }) => status === "succeeded");
  const failedShown = failed.slice(0, ITEMS_SHOWN);

  const arriving = arrivedAt(trail, step.id);
  const values = new EarlierValues(trail, step);
  const itemsAt = (indexes: number[]) =>
    indexes
      .map((index) => arriving[index])
      .filter((item) => item !== undefined);
  const firstIndexes = [...arriving.slice(0, ITEMS_SHOWN).keys()];
  const looked = itemsAt([
    ...firstIndexes,
    ...[...failedShown, ...unsure].map(({ itemIndex }) => itemIndex),
  ]);

  const own = [whole, ...succeeded.slice(0, ITEMS_SHOWN)];
  const places = [...own, ...failedShown, ...unsure].flatMap((row) =>
    row ? [{ stepId: step.id, itemIndex: row.itemIndex }] : [],
  );
  const needed = [...places, ...values.placesFor(looked)];
  const [found, trigger] = await Promise.all([
    reader.rows([
      ...new Map(needed.map((place) => [keyOf(place), place])).values(),
    ]),
    values.useTrigger ? reader.trigger() : null,
  ]);
  const data: DataRead = {
    rows: new Map(found.map((row) => [keyOf(row), row])),
    trigger,
  };

  const sources = (indexes: number[], count: number) =>
    values.sources(itemsAt(indexes), count, data);
  const settingsOf = (itemIndex: number) => {
    const settings = data.rows.get(
      keyOf({ stepId: step.id, itemIndex }),
    )?.failedSettings;
    if (!settings) return null;
    const schema = describe(step)?.input;
    return byField([withoutHidden(settings, schema)], 1, schema);
  };
  const sentItem = ({ itemIndex, error }: (typeof sent)[number]): SentItem => {
    const settings = settingsOf(itemIndex);
    return {
      itemIndex,
      error: withNames(error?.message ?? "", trail.document),
      settings,
      sources: settings ? [] : sources([itemIndex], 1),
    };
  };

  const settings = settingsOf(WHOLE_STEP);
  return {
    input: settings
      ? { kind: "settings", settings }
      : { kind: "sources", sources: sources(firstIndexes, arriving.length) },
    output: outputOf(step, whole, succeeded, data),
    failed: failedShown.map(sentItem),
    failedCount: failed.length,
    unsure: unsure.map(sentItem),
  };
}

/** Without what only the panel uses, such as the columns that it saw. */
const withoutHidden = (
  settings: JsonObject,
  schema: DescribedSchema | undefined,
): JsonObject =>
  Object.fromEntries(
    Object.entries(settings).filter(([name]) => {
      const setting = schema?.properties?.[name];
      return !setting || setting.field;
    }),
  );

function outputOf(
  step: WorkflowStep,
  whole: { origins: unknown } | undefined,
  succeeded: { itemIndex: number; origins: readonly unknown[] | null }[],
  data: DataRead,
): StepData["output"] {
  const isSent = succeeded.length > 0;
  const shown = isSent
    ? succeeded.slice(0, ITEMS_SHOWN).map(({ itemIndex }) => itemIndex)
    : [WHOLE_STEP];
  const outputs = shown.flatMap(
    (itemIndex) =>
      data.rows.get(keyOf({ stepId: step.id, itemIndex }))?.output ?? [],
  );
  if (!whole && !isSent) return null;
  if (outputs.some(({ kind }) => kind === "file")) return "too-large";
  const items = outputs.flatMap((output) =>
    output.kind === "file" ? [] : output.items,
  );
  if (outputs.length === 0) return null;
  const count = isSent
    ? succeeded.reduce((all, { origins }) => all + (origins?.length ?? 0), 0)
    : outputs.reduce(
        (all, output) =>
          all + (output.kind === "full" ? output.items.length : output.count),
        0,
      );
  // Of a list that nobody uses, only a small part is kept, and nothing if even
  // its first item is large.
  if (items.length === 0 && count > 0) return "too-large";
  if (items.length > 0 && items.every(isLost)) return "answer-lost";
  return byField(items, count, describe(step)?.output);
}

/** Whether a person said that it arrived, so that nobody knows the answer. */
const isLost = (item: JsonObject) => Object.hasOwn(item, ANSWER_LOST);

/** Finds the values of earlier steps that a step's settings refer to. */
class EarlierValues {
  private readonly references: Reference[];

  constructor(
    private readonly trail: RunTrail,
    { settings }: WorkflowStep,
  ) {
    const all = referencesIn(settings).map((reference): [string, Reference] => [
      `${reference.stepId}.${reference.path}`,
      reference,
    ]);
    // In the order the steps ran. The saved settings have no order of their own.
    const order = [
      ...planRun(trail.document, trail.triggerStepId).map(
        ({ step }) => step.id,
      ),
      INPUTS,
    ];
    this.references = [...new Map(all).values()].sort(
      (a, b) => order.indexOf(a.stepId) - order.indexOf(b.stepId),
    );
  }

  /** Whether any of them comes from what started the run. */
  get useTrigger() {
    const { triggerStepId } = this.trail;
    return this.references.some(({ stepId }) => stepId === triggerStepId);
  }

  /** The rows that hold them. */
  placesFor(items: ItemOrigin[]): RowPlace[] {
    return this.references.flatMap(({ stepId }) =>
      items.flatMap((item) => this.find(stepId, item)?.row ?? []),
    );
  }

  /** One table for each earlier step, with a row for each item. */
  sources(items: ItemOrigin[], count: number, data: DataRead): Source[] {
    const byStep = Map.groupBy(this.references, ({ stepId }) => stepId);
    return [...byStep].map(([stepId, references]) => {
      const step = this.trail.document.steps.find(({ id }) => id === stepId);
      const isInput = stepId === INPUTS;
      // A step that gave one item gives every item the same values.
      const isOne =
        isInput || this.trail.outputs.get(stepId)?.origins.length === 1;
      const rows = (isOne ? items.slice(0, 1) : items).map((item) => {
        const found = isInput
          ? this.inputs()
          : this.valueAt(stepId, item, data);
        return references.map(({ path }) =>
          found === TOO_LARGE
            ? "Too large to show"
            : ((fieldOf(found, path) ?? null) as Json),
        );
      });
      const columns = references.map(({ path }) =>
        isInput ? this.labelOf(path) : titleOf(step, path),
      );
      return {
        name: isInput ? "Workflow inputs" : (step?.name ?? stepId),
        columns,
        rows,
        raw: rows.map((values) =>
          Object.fromEntries(
            references.map(({ path }, at) => [path, values[at] ?? null]),
          ),
        ),
        count: isOne ? rows.length : count,
        unknown: 0,
      };
    });
  }

  private inputs(): JsonObject {
    return Object.fromEntries(
      this.trail.document.inputs.map(({ name, value }) => [name, value]),
    );
  }

  private labelOf(name: string) {
    const input = this.trail.document.inputs.find((one) => one.name === name);
    return input?.label ?? name;
  }

  private valueAt(stepId: string, item: ItemOrigin, data: DataRead) {
    const found = this.find(stepId, item);
    if (!found) return undefined;
    if (found.row === null) {
      return data.trigger ? data.trigger[found.at] : TOO_LARGE;
    }
    const output = data.rows.get(keyOf(found.row))?.output;
    if (output?.kind === "file") return TOO_LARGE;
    return output?.items[found.at];
  }

  /** The row that holds the item of an earlier step, and its place in there. */
  private find(
    stepId: string,
    item: ItemOrigin,
  ): { row: RowPlace | null; at: number } | null {
    const { outputs, rows, triggerStepId } = this.trail;
    if (stepId === INPUTS || !outputs.has(stepId)) return null;
    let index: number;
    try {
      index = matchingItem(stepId, item, outputs);
    } catch {
      // Then the step itself failed with the reason.
      return null;
    }
    if (stepId === triggerStepId) return { row: null, at: index };
    let before = 0;
    for (const { itemIndex, status, origins } of rows.get(stepId) ?? []) {
      if (itemIndex === WHOLE_STEP || status !== "succeeded") continue;
      const count = origins?.length ?? 0;
      if (index < before + count) {
        return { row: { stepId, itemIndex }, at: index - before };
      }
      before += count;
    }
    return { row: { stepId, itemIndex: WHOLE_STEP }, at: index };
  }
}

/** A field has its title, and one deeper inside is named by its path. */
const titleOf = (step: WorkflowStep | undefined, path: string): string =>
  (step && describe(step)?.output.properties?.[path]?.title) ||
  path ||
  "Everything";

/**
 * The first items, with the fields that the schema names and at least one of
 * them has.
 */
function byField(
  items: JsonObject[],
  count: number,
  schema: DescribedSchema | undefined,
): Items {
  const shown = firstOf(items);
  const fields = Object.entries(schema?.properties ?? {}).filter(([name]) =>
    shown.some((item) => item[name] !== undefined),
  );
  return {
    columns: fields.map(([name, { title }]) => title ?? name),
    rows: shown.map((item) => fields.map(([name]) => item[name] ?? null)),
    raw: shown.map((item) => (isLost(item) ? null : item)),
    count,
    unknown: shown.filter(isLost).length,
  };
}

/** As many as a page shows, and fewer when they are large. Never none. */
function firstOf(items: JsonObject[]): JsonObject[] {
  let size = 0;
  return items.slice(0, ITEMS_SHOWN).filter((item, at) => {
    size += JSON.stringify(item).length;
    return at === 0 || size <= MOST_BYTES;
  });
}
