import type { FileStore } from "../contracts/file-store";
import type {
  ActionLine,
  DueRun,
  HistoryRun,
  HistoryStep,
  HistoryStore,
  WantedItems,
} from "../contracts/history-store";
import type { Json, JsonObject } from "../contracts/json";
import { WHOLE_STEP } from "../contracts/run-store";
import type { PublishedWorkflow } from "../contracts/workflow";
import { readItems } from "../engine/outputs";
import type { RunOutput } from "../engine/plan";
import type { AnyNode, KeptAs } from "../node-format/define-node";
import { PermanentError } from "../node-format/errors";
import type { NodeList } from "../node-format/node-list";
import { INPUTS, referencesIn } from "../references/reference";
import { asText, resolveSettings } from "../references/resolve";
import type { Draft, Drafts } from "./lines";

const LONGEST_REASON = 300;

interface Source {
  due: DueRun;
  run: HistoryRun;
  workflow: PublishedWorkflow;
  nodes: NodeList;
  history: HistoryStore;
  files: FileStore;
}

/**
 * Adds the values that each node keeps. All of them are read in one trip, however
 * many lines there are. A value that nobody can tell is left out.
 */
export async function withKeptValues(
  { lines, outputs }: Drafts,
  source: Source,
): Promise<ActionLine[]> {
  const steps = new Map(source.workflow.steps.map((step) => [step.id, step]));
  const reader = new Reader(source);
  const plans = lines.map((line) => {
    const step = steps.get(line.stepId);
    const node = step && source.nodes.find(step.type, step.version);
    if (!step || !node?.dashboard) return null;
    const isSame = line.version === source.run.version;
    // Before the run was moved, the step may have had other settings.
    const settings = isSame ? step.settings : {};
    return planOf(line, settings, node, reader);
  });
  const referred = new Set(plans.flatMap((plan) => plan?.referred ?? []));
  await reader.read();
  const filled = new Map([
    ...outputs,
    ...[...referred].flatMap((stepId): [string, RunOutput][] => {
      const output = outputs.get(stepId);
      return output
        ? [[stepId, { ...output, items: reader.itemsOf(stepId) }]]
        : [];
    }),
  ]);
  const references = {
    outputs: filled,
    inputs: Object.fromEntries(
      source.workflow.inputs.map(({ name, value }) => [name, value]),
    ),
  };
  return lines.map((draft, index) => {
    const { row: _row, given: _given, origin: _origin, ...line } = draft;
    const plan = plans[index];
    if (!plan) return { ...line, kept: null };
    const kept: JsonObject = {};
    for (const { name, as, valuesOf } of plan.values) {
      const value = keptValue(valuesOf(references), as);
      if (value !== undefined) kept[name] = value;
    }
    return {
      ...line,
      error: line.error ?? plan.reason(),
      kept: Object.keys(kept).length > 0 ? kept : null,
    };
  });
}

type References = Parameters<typeof resolveSettings>[3];

interface Plan {
  values: {
    name: string;
    as: KeptAs;
    /** One for each item. Empty if they are not known. */
    valuesOf(references: References): unknown[];
  }[];
  /** Why its items took the way for what went wrong, if they did. */
  reason(): string | null;
  /** The earlier steps whose values fill in its settings. */
  referred: string[];
}

/** Says where each value of a line comes from, and asks for it. */
function planOf(
  line: Draft,
  written: JsonObject,
  node: AnyNode,
  reader: Reader,
): Plan {
  const { output = {}, settings = {}, failedWay } = node.dashboard ?? {};
  const { row, given } = line;
  const hasOutput = line.status === "succeeded" && !row?.isAnswerLost;
  const itemsWith = (fields: string[]) => {
    const items = row
      ? reader.want(row, "output", fields)
      : reader.wantStart(line.stepId, fields);
    return () => given.map((index) => items()[index]);
  };
  const referred: string[] = [];

  /** The setting as the node got it. */
  const settingOf = (name: string): Plan["values"][number]["valuesOf"] => {
    if (!row) return () => [];
    // Those of a step that succeeded belong to an item that did not.
    if (row.hasFilledSettings && !hasOutput) {
      const saved = reader.want(row, "settings", [name]);
      return () => saved().map((item) => asOneText(item[name]));
    }
    const { origin } = line;
    const setting = written[name];
    if (setting === undefined || !origin) return () => [];
    for (const { stepId, path } of referencesIn(setting)) {
      if (stepId === INPUTS) continue;
      referred.push(stepId);
      reader.wantStep(stepId, path);
    }
    return (references) => {
      try {
        const filled = resolveSettings(
          node,
          { [name]: setting },
          origin,
          references,
        );
        return [asOneText(filled[name])];
      } catch (error) {
        // Nothing leads to such a value, or a person said only that it arrived.
        if (error instanceof PermanentError) return [];
        throw error;
      }
    };
  };

  const values = [
    ...Object.entries(output).map(([name, as = "value"]) => {
      if (!hasOutput) return { name, as, valuesOf: settingOf(name) };
      const items = itemsWith([name]);
      return { name, as, valuesOf: () => items().map((item) => item?.[name]) };
    }),
    ...Object.entries(settings).map(([name, as = "value"]) => ({
      name,
      as,
      valuesOf: settingOf(name),
    })),
  ];
  if (!hasOutput || !failedWay || line.way !== failedWay.branch) {
    return { values, reason: () => null, referred };
  }
  const items = itemsWith(failedWay.reason);
  const reason = () => {
    const [first] = items();
    const parts = failedWay.reason.flatMap((name) => first?.[name] || []);
    return parts.map(asText).join(": ").slice(0, LONGEST_REASON) || "Failed";
  };
  return { values, reason, referred };
}

/** A list of texts, such as recipients, as a person would write it. */
const asOneText = (value: unknown) =>
  Array.isArray(value) ? value.map(asText).join(", ") : value;

function keptValue(values: unknown[], as: KeptAs): Json | undefined {
  const [first] = values;
  switch (as) {
    case "value":
      return first === null || first === "" ? undefined : (first as Json);
    case "address":
      return typeof first === "string" ? withoutSecrets(first) : undefined;
    case "length":
      return values.length > 0 && values.every(Array.isArray)
        ? values.flat().length
        : undefined;
    case "range":
      return values.length > 0 && values.every((one) => typeof one === "number")
        ? {
            least: values.reduce((a, b) => Math.min(a, b)),
            most: values.reduce((a, b) => Math.max(a, b)),
            sum: values.reduce((a, b) => a + b),
          }
        : undefined;
  }
}

function withoutSecrets(address: string): string {
  const url = URL.parse(address);
  if (url) return `${url.origin}${url.pathname}`;
  return address.replace(/[?#].*$/s, "").replace(/\/\/[^/]*@/, "//");
}

type Items = () => JsonObject[];

/** Collects what all lines want, and reads each row once. */
class Reader {
  private readonly wanted = new Map<
    string,
    { from: WantedItems; file: string | null; fields: Set<string> }
  >();
  private readonly askedSteps = new Set<string>();
  private readonly found = new Map<string, JsonObject[]>();
  private readonly byStep: Map<string, HistoryStep[]>;

  constructor(private readonly source: Source) {
    const { steps, split } = source.run;
    // The runs of a split have the item in themselves.
    const earlier = (split?.earlierSteps ?? []).filter(
      ({ stepId }) => stepId !== source.run.startStepId,
    );
    this.byStep = Map.groupBy([...earlier, ...steps], ({ stepId }) => stepId);
  }

  want(row: HistoryStep, from: "output" | "settings", fields: string[]): Items {
    return this.ask({ ...rowOf(row), from, fields }, row.file);
  }

  /** What the run began with, or the first run if this step started that one. */
  wantStart(stepId: string, fields: string[]): Items {
    const { due, run } = this.source;
    const runId =
      stepId === run.split?.trigger.stepId
        ? run.split.trigger.runId
        : due.runId;
    return this.ask(
      { runId, stepId, itemIndex: WHOLE_STEP, from: "start", fields },
      null,
    );
  }

  /** The same field of every item that an earlier step gave. */
  wantStep(stepId: string, field: string) {
    // Every line of a step asks for the same, and there can be thousands.
    const asked = `${stepId} ${field}`;
    if (this.askedSteps.has(asked)) return;
    this.askedSteps.add(asked);
    if (this.isStart(stepId)) {
      this.wantStart(stepId, [field]);
      return;
    }
    for (const row of this.rowsWithItems(stepId)) {
      this.want(row, "output", [field]);
    }
  }

  async read(): Promise<void> {
    const { due, history, files } = this.source;
    const all = [...this.wanted].map(([key, { from, file, fields }]) => ({
      key,
      file: from.from === "output" ? file : null,
      wanted: { ...from, fields: [...fields] },
    }));
    const inRows = all.filter(({ file }) => file === null);
    if (inRows.length > 0) {
      const items = await history.readItems(
        due.workspaceId,
        inRows.map(({ wanted }) => wanted),
      );
      for (const [index, { key }] of inRows.entries()) {
        this.found.set(key, items[index] ?? []);
      }
    }
    // One after another, because each can be as large as a run may hold.
    for (const { key, file, wanted } of all) {
      if (file === null) continue;
      const items = await readItems(
        { kind: "file", key: file, count: 0 },
        { files, workspaceId: due.workspaceId, runId: wanted.runId },
      );
      this.found.set(key, items);
    }
  }

  /** Everything that an earlier step gave, each item at its own place. */
  itemsOf(stepId: string): JsonObject[] {
    const { split, startStepId } = this.source.run;
    if (!this.isStart(stepId)) {
      return this.rowsWithItems(stepId).flatMap(
        (row) => this.found.get(keyOf({ ...rowOf(row), from: "output" })) ?? [],
      );
    }
    const items = this.wantStart(stepId, [])();
    if (!split || stepId !== startStepId) return items;
    const placed: JsonObject[] = [];
    placed[split.itemIndex] = items[0] ?? {};
    return placed;
  }

  private isStart(stepId: string) {
    const { split, startStepId } = this.source.run;
    return stepId === startStepId || stepId === split?.trigger.stepId;
  }

  /** A step that sends something keeps what it gave with each item. */
  private rowsWithItems(stepId: string): HistoryStep[] {
    const rows = (this.byStep.get(stepId) ?? []).filter(
      ({ status }) => status === "succeeded",
    );
    const ofItems = rows
      .filter(({ itemIndex }) => itemIndex !== WHOLE_STEP)
      .sort((a, b) => a.itemIndex - b.itemIndex);
    return ofItems.length > 0 ? ofItems : rows;
  }

  private ask(wanted: WantedItems, file: string | null): Items {
    const key = keyOf(wanted);
    const asked = this.wanted.get(key) ?? {
      from: wanted,
      file,
      fields: new Set(),
    };
    for (const field of wanted.fields) asked.fields.add(field);
    this.wanted.set(key, asked);
    return () => this.found.get(key) ?? [];
  }
}

const rowOf = ({ runId, stepId, itemIndex }: HistoryStep) => ({
  runId,
  stepId,
  itemIndex,
});

const keyOf = ({
  runId,
  stepId,
  itemIndex,
  from,
}: Omit<WantedItems, "fields">) => `${from} ${runId} ${stepId} ${itemIndex}`;
