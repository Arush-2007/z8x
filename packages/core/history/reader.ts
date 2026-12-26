import type { FileStore } from "../contracts/file-store";
import type {
  DueRun,
  HistoryRun,
  HistoryStep,
  HistoryStore,
  WantedItems,
} from "../contracts/history-store";
import type { JsonObject } from "../contracts/json";
import { WHOLE_STEP } from "../contracts/run-store";
import type { PublishedWorkflow } from "../contracts/workflow";
import { readItems } from "../engine/outputs";
import type { NodeList } from "../node-format/node-list";
import { asText } from "../references/resolve";

/** What the history of one run is made of. */
export interface Source {
  due: DueRun;
  run: HistoryRun;
  workflow: PublishedWorkflow;
  nodes: NodeList;
  history: HistoryStore;
  files: FileStore;
}

/** A list of texts, such as recipients, as a person would write it. */
export const asOneText = (value: unknown) =>
  Array.isArray(value) ? value.map(asText).join(", ") : value;

export type Items = () => JsonObject[];

/** Collects what all lines want, and reads each row once. */
export class Reader {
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
