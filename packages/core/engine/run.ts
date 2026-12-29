import type { Adapters } from "../contracts/adapters";
import type { ItemOrigin, SavedError } from "../contracts/items";
import type { JsonObject } from "../contracts/json";
import {
  type ClaimedRun,
  type LoadedRun,
  type RunEnd,
  type RunPause,
  type SavedStep,
  WHOLE_STEP,
} from "../contracts/run-store";
import type { PublishedWorkflow } from "../contracts/workflow";
import { DEFAULT_AT_ONCE, type Resumed } from "../node-format/define-node";
import type { NodeList } from "../node-format/node-list";
import {
  addExtras,
  type CallContext,
  callNode,
  type FailedCall,
  type GivenItem,
  type ReadyStep,
  savedError,
} from "./call";
import { RunConnections } from "./connections";
import { Journal, noExtras, RunLost } from "./journal";
import {
  asSample,
  inFull,
  type ResultFiles,
  readItems,
  sizeOf,
} from "./outputs";
import {
  arrivingItems,
  divideAtSplits,
  type PlannedStep,
  planRun,
  type RunOutput,
  reachedAnEnd,
} from "./plan";
import type { EngineSettings } from "./settings";
import { retryDelay, sleep } from "./time";

/** What every run of one worker shares. */
export interface Engine {
  adapters: Adapters;
  nodes: NodeList;
  settings: EngineSettings;
  /** Published versions never change, so they are kept in memory. */
  versions: Map<string, PublishedWorkflow>;
  /** Aborted when the worker shuts down. */
  stopping: AbortSignal;
}

/** Why a run does not go on to its next step. */
type Halt =
  | { pause: RunPause }
  /** `finished` becomes the status that fits what happened to the items. */
  | { end: "stopped" | "finished" | "failed" };

const VERSIONS_KEPT = 200;

/** Runs one claimed run until it ends, pauses or is lost to another worker. */
export async function executeRun(
  claim: ClaimedRun,
  claimedAt: number,
  engine: Engine,
): Promise<void> {
  const { adapters, settings } = engine;
  const isEnding = claim.stopRequested || isGivenUp(claim, settings);
  const loaded = await load(claim, engine, isEnding).catch((error) => {
    if (!isEnding) throw error;
    // It ends all the same, only without the name of a step. Otherwise a run that
    // can never be loaded would come back for ever, and nobody could stop it.
    console.error(`Run ${claim.runId} could not be loaded`, error);
    return "unreadable" as const;
  });
  if (!loaded) return;

  const journal = new Journal(adapters.runs, claim, settings, claimedAt);
  try {
    if (loaded === "unreadable") {
      const status = claim.stopRequested ? "stopped" : "failed";
      await journal.finish({ status, split: [] });
      return;
    }
    const { run, workflow } = loaded;
    await new Run(claim, run, workflow, journal, engine).execute();
  } catch (error) {
    // Whoever has the run now goes on from the last save.
    if (!(error instanceof RunLost)) throw error;
  } finally {
    journal.close();
  }
}

/** Its worker died too often without any progress. */
const isGivenUp = ({ attempts }: ClaimedRun, settings: EngineSettings) =>
  attempts > settings.crashesPerRun;

async function load(
  claim: ClaimedRun,
  { adapters, versions }: Engine,
  isEnding: boolean,
): Promise<{ run: LoadedRun; workflow: PublishedWorkflow } | null> {
  const known = versions.get(claim.workflowVersionId);
  const run = await adapters.runs.loadRun(claim, {
    withWorkflow: !known,
    withOutputs: !isEnding,
  });
  if (!run) return null;
  const workflow = known ?? run.workflow;
  if (!workflow) throw new Error("The workflow version was not loaded");
  keep(versions, claim.workflowVersionId, workflow);
  return { run, workflow };
}

/** Remembers the versions used last, and forgets the oldest. */
function keep(
  versions: Map<string, PublishedWorkflow>,
  id: string,
  workflow: PublishedWorkflow,
) {
  versions.delete(id);
  versions.set(id, workflow);
  const [oldest] = versions.keys();
  if (versions.size > VERSIONS_KEPT && oldest) versions.delete(oldest);
}

/** Thrown into whatever the run is doing when its time is up. */
class TimeUp extends Error {}

/** The results of the run are more than it may hold in memory. */
class TooMuchHeld extends Error {}

class Run {
  private readonly outputs = new Map<string, RunOutput>();
  private readonly saved: SavedRows;
  /** What this run does itself. The runs of a split do what comes after it. */
  private readonly plan: PlannedStep[];
  /** The splits among them, by step id. */
  private readonly splits: Set<string>;
  private readonly files: ResultFiles;
  private readonly context: CallContext;
  private readonly timeUp = new AbortController();
  /** Finished steps and sent items, which is what the step limit counts. */
  private counted: number;
  /** How large the results are that later steps use, in bytes. */
  private held = 0;
  private hasFailures = false;
  /** All items of some step failed. */
  private hasFailedStep = false;
  private lastBreath = Date.now();

  constructor(
    private readonly claim: ClaimedRun,
    private readonly loaded: LoadedRun,
    private readonly workflow: PublishedWorkflow,
    private readonly journal: Journal,
    private readonly engine: Engine,
  ) {
    const { own, splits } = divideAtSplits(
      planRun(workflow, loaded.startStepId),
      ({ type, version }) => engine.nodes.find(type, version)?.splits === true,
    );
    this.plan = own;
    this.splits = new Set(splits.map(({ step }) => step.id));
    this.files = {
      files: engine.adapters.files,
      workspaceId: claim.workspaceId,
      runId: claim.runId,
    };
    this.context = {
      adapters: engine.adapters,
      claim,
      journal,
      connections: new RunConnections(engine.adapters, claim.workspaceId),
      references: {
        outputs: this.outputs,
        inputs: Object.fromEntries(
          workflow.inputs.map(({ name, value }) => [name, value]),
        ),
      },
      timeZone: loaded.timeZone,
      cut: AbortSignal.any([journal.lost, this.timeUp.signal]),
      stopping: engine.stopping,
    };
    // Kept until its outcome is known, so that no save in between forgets it.
    journal.inFlight = loaded.inFlight;
    this.saved = byStep(loaded.steps);
    this.counted = loaded.steps.filter(
      ({ status }) => status !== "waiting",
    ).length;
  }

  async execute(): Promise<void> {
    const { settings } = this.engine;
    const timeLeft = settings.activeMsPerRun - this.loaded.activeMs;
    const timer = setTimeout(
      () => this.timeUp.abort(new TimeUp()),
      Math.max(0, timeLeft),
    );
    let current: PlannedStep | undefined;
    try {
      if (this.claim.stopRequested) {
        this.failSending(MAYBE_SENT);
        return await this.leave({ end: "stopped" });
      }
      if (isGivenUp(this.claim, settings)) {
        current = this.firstLeft();
        return await this.failAt(
          current,
          `The worker stopped ${settings.crashesPerRun} times while it was running this step`,
        );
      }
      await this.restore();
      for (current of this.plan) {
        if (this.outputs.has(current.step.id) || this.isDone(current.step.id)) {
          continue;
        }
        const halt = this.haltNow() ?? (await this.runStep(current));
        if (halt) return await this.leave(halt);
        await this.breathe();
      }
      await this.leave({ end: "finished" }, this.runsToMake());
    } catch (error) {
      if (error instanceof TooMuchHeld) {
        return await this.failAt(current ?? this.firstLeft(), error.message);
      }
      if (!(error instanceof TimeUp)) throw error;
      const minutes = settings.activeMsPerRun / 60_000;
      await this.failAt(
        current,
        `This run worked for more than ${minutes} minutes`,
      );
    } finally {
      clearTimeout(timer);
      // A node that is still busy may not send anything from now on.
      this.timeUp.abort(new TimeUp());
    }
  }

  // ------------------------------------------------------- Before the steps

  /** Puts the saved results back in memory. Nothing saved is calculated again. */
  private async restore(): Promise<void> {
    const { triggerData, startStepId, split } = this.loaded;
    // The start did its work before this run began. So a run of a split does not
    // read the list that was split, unless a later step refers to it.
    const left = this.plan.filter(
      ({ step }) => step.id !== startStepId && !this.isDone(step.id),
    );
    const needed = new Set(left.map(({ step }) => step.id));
    const putBack = async (id: string, rows: Map<number, SavedStep>) => {
      const whole = rows.get(WHOLE_STEP);
      if (whole?.status !== "succeeded") return;
      const isNeeded =
        this.splits.has(id) ||
        this.workflow.usedBy[id]?.some((user) => needed.has(user));
      this.outputs.set(id, {
        items: isNeeded ? await this.savedItems(rows, whole) : [],
        origins: whole.origins ?? [],
        branches: whole.branches,
      });
    };
    const earlier = byStep(split?.earlierSteps ?? []);
    const splitRow = earlier.get(startStepId)?.get(WHOLE_STEP);
    earlier.delete(startStepId);
    await Promise.all([
      this.context.connections.read(left.map(({ step }) => step.connectionId)),
      ...[...earlier].map(([id, rows]) => putBack(id, rows)),
      ...this.plan.map(async ({ step: { id } }) => {
        const rows = this.saved.get(id);
        if (!rows || !this.isDone(id)) return;
        const whole = rows.get(WHOLE_STEP);
        if (whole) this.noteFailures(whole);
        await putBack(id, rows);
      }),
    ]);

    if (!split) {
      this.outputs.set(startStepId, {
        items: triggerData,
        origins: triggerData.map(() => []),
        branches: null,
      });
      return;
    }
    // The one item stays at its own place among those of the split, so that its
    // origins lead back to where it came from, and to nothing else.
    const items: JsonObject[] = [];
    items[split.itemIndex] = triggerData[0] ?? {};
    this.outputs.set(startStepId, {
      items,
      origins: splitRow?.origins ?? [],
      branches: splitRow?.branches ?? null,
      only: split.itemIndex,
    });
  }

  /** A `write` keeps its output with each item, any other step in one place. */
  private async savedItems(
    rows: Map<number, SavedStep>,
    whole: SavedStep,
  ): Promise<JsonObject[]> {
    const itemRows = [...rows.values()].filter(
      (row) => row.itemIndex !== WHOLE_STEP && row.status === "succeeded",
    );
    itemRows.sort((a, b) => a.itemIndex - b.itemIndex);
    const saved = itemRows.length > 0 ? itemRows : [whole];
    for (const { output } of saved) this.held += sizeOf(output);
    this.refuseTooMuch();
    const items = await Promise.all(
      saved.map(({ output }) => readItems(output, this.files)),
    );
    return items.flat();
  }

  /**
   * The step to name when the run fails before it goes on. The start did its work
   * before this run began, so it is named only if all others are done.
   */
  private firstLeft(): PlannedStep | undefined {
    const { startStepId } = this.loaded;
    return (
      this.plan.find(
        ({ step }) => step.id !== startStepId && !this.isDone(step.id),
      ) ?? this.plan[0]
    );
  }

  /** Called before more is read or sent, so one run cannot use up the memory. */
  private refuseTooMuch() {
    const { megabytesOfResultsPerRun } = this.engine.settings;
    if (this.held <= megabytesOfResultsPerRun * 1024 * 1024) return;
    throw new TooMuchHeld(
      `The results of this run are too large. At this step they passed ${megabytesOfResultsPerRun} MB together. Fetch less in one run, such as fewer or smaller pages`,
    );
  }

  private isDone(stepId: string): boolean {
    const whole = this.saved.get(stepId)?.get(WHOLE_STEP);
    return whole !== undefined && whole.status !== "waiting";
  }

  // --------------------------------------------------------------- One step

  private async runStep(planned: PlannedStep): Promise<Halt | null> {
    const { step } = planned;
    const arriving = arrivingItems(planned, this.outputs);
    if (arriving.length === 0) {
      this.journal.add([row(step.id, { status: "skipped" })]);
      this.counted += 1;
      return null;
    }
    const node = this.engine.nodes.find(step.type, step.version);
    if (!node) {
      return this.failStep(
        step.id,
        `The node “${step.type}” version ${step.version} does not exist`,
      );
    }
    const ready: ReadyStep = { ...planned, node, arriving };
    return node.sideEffect === "write"
      ? this.runWrite(ready)
      : this.runWhole(ready);
  }

  /** Runs a step that sends nothing: one call with all items, saved as one row. */
  private async runWhole(ready: ReadyStep): Promise<Halt | null> {
    const { step, node, arriving } = ready;
    if (this.counted >= this.engine.settings.stepsPerRun) {
      return this.failTooLong(step.id);
    }
    const before = this.saved.get(step.id)?.get(WHOLE_STEP);
    const startedAt = before?.startedAt ?? new Date();
    // Stays with the step, so that a later try is not a second wait.
    let waitedFor = before?.waitedFor ?? null;
    const resumed = this.resumedAfter(step.id, waitedFor);
    let tries = before?.attempts ?? 0;
    let given = before ? await this.givenBefore(before, ready) : [];
    let extras = noExtras();
    const failed: FailedCall[] = [];

    const done = new Set(given.flatMap(({ from }) => from));
    let left = arriving.map((_, index) => index).filter((i) => !done.has(i));

    /** What to save, whether the step is over or will go on later. */
    const record = async (
      status: SavedStep["status"],
      error: SavedError | null,
    ) => {
      const items = given.map(({ data }) => data);
      const isUsed =
        this.workflow.usedBy[step.id] !== undefined || this.splits.has(step.id);
      // A split is always kept whole. If the run moves to a version in which more
      // comes after it, a run is made from every one of its items.
      const inBrief =
        node.sideEffect === "none" &&
        !isUsed &&
        !node.splits &&
        status !== "waiting";
      const output = inBrief
        ? asSample(items)
        : await inFull(items, step.id, this.files);
      if (status === "succeeded" && isUsed) {
        this.held += sizeOf(output);
        // What it cost is saved even if its result is refused.
        this.journal.add([], { ...noExtras(), costUsd: extras.costUsd });
        extras.costUsd = 0;
        this.refuseTooMuch();
      }
      const result = {
        origins: given.map(({ from }) => originsOf(from, ready)),
        branches: node.branches ? given.map(({ branch }) => branch) : null,
      };
      this.journal.add(
        [
          row(step.id, {
            status,
            output: status === "failed" ? null : output,
            ...result,
            attempts: tries,
            error,
            failedSettings: failed.find((item) => item.settings)?.settings,
            startedAt,
            finishedAt: status === "waiting" ? null : new Date(),
            waitedFor,
          }),
        ],
        extras,
      );
      extras = noExtras();
      if (status === "waiting") return;
      this.counted += 1;
      this.noteFailures({ status, error });
      if (status === "succeeded") {
        this.outputs.set(step.id, { items: isUsed ? items : [], ...result });
      }
    };

    while (left.length > 0) {
      const result = await callNode(ready, left, this.context, resumed);
      tries += 1;
      given = [...given, ...result.given];
      extras = addExtras(extras, result.extras);

      if (result.isStop) {
        await record("succeeded", null);
        return { end: "finished" };
      }
      if (result.pause) {
        // It did what it should, so this was no failed try. What failed besides
        // is called again with the rest, and fails again then.
        tries -= 1;
        waitedFor = "ask" in result.pause ? "person" : "time";
        // Saved in the same statement as the pause. A row that says the step has
        // waited, on a run that does not wait, would cut the wait short.
        await record("waiting", null);
        return { pause: result.pause };
      }

      const signIn = result.failed.find(isKind("sign-in-expired"));
      if (signIn) {
        // Nothing was tried yet if the app refused the sign-in.
        tries -= 1;
        await record("waiting", savedError(signIn));
        return { pause: { status: "paused" } };
      }
      const again = result.failed.filter(canRetry);
      const isLastTry = tries >= this.engine.settings.triesPerStep;
      failed.push(
        ...result.failed.filter((item) => isLastTry || !canRetry(item)),
      );
      if (again.length === 0 || isLastTry) break;

      left = again.map(({ index }) => index);
      const delay = this.delayFor(again, tries);
      const wakeAt = new Date(Date.now() + delay);
      const [first] = again;
      const reason = first ? savedError(first) : null;
      if (
        node.sideEffect === "paid" &&
        delay <= this.engine.settings.longestWaitInPlaceMs
      ) {
        // What was paid for is saved before the wait, so a crash cannot lose it.
        await record("waiting", reason);
        await this.journal.save();
      }
      if (await this.waitInPlace(delay)) continue;
      await record("waiting", reason);
      return { pause: { status: "queued", wakeAt } };
    }

    if (
      this.splits.has(step.id) &&
      this.counted + given.length > this.engine.settings.stepsPerRun
    ) {
      return this.failStep(
        step.id,
        `This would split into ${given.length} runs, and the limit is ${this.engine.settings.stepsPerRun}`,
      );
    }
    await record(...verdict(failed, arriving.length));
    // Its answer cost money or cannot be had again, so it is not left in memory.
    if (node.sideEffect === "paid") await this.journal.save();
    return null;
  }

  /** Why a step is called again, if it had asked to wait. */
  private resumedAfter(
    stepId: string,
    waitedFor: SavedStep["waitedFor"],
  ): Resumed | null {
    if (waitedFor === null) return null;
    if (waitedFor === "time") return { after: "wait" };
    const { approval } = this.loaded;
    if (approval?.stepId !== stepId) {
      throw new Error(`The question of the step “${stepId}” has no answer`);
    }
    return { after: "ask", answer: approval.answer, edits: approval.edits };
  }

  /** The part of a step that worked before it had to wait for a retry. */
  private async givenBefore(
    before: SavedStep,
    { arriving }: ReadyStep,
  ): Promise<GivenItem[]> {
    const places = new Map(
      arriving.map(([stepId, index], place) => [`${stepId} ${index}`, place]),
    );
    const items = await readItems(before.output, this.files);
    return items.map((data, at) => ({
      data,
      from: (before.origins?.[at] ?? []).map(
        ([stepId, index]) => places.get(`${stepId} ${index}`) ?? 0,
      ),
      branch: before.branches?.[at] ?? null,
    }));
  }

  /**
   * Runs a step that sends something. Items go out in small groups. Before each
   * group, one statement saves the results of the last one and names the items
   * that are about to be sent, so a crash leaves at most one group in doubt.
   */
  private async runWrite(ready: ReadyStep): Promise<Halt | null> {
    const { step, node, arriving } = ready;
    const { settings } = this.engine;
    const rows = this.saved.get(step.id) ?? new Map<number, SavedStep>();
    const atOnce = node.atOnce ?? DEFAULT_AT_ONCE;
    const startedAt = new Date();
    const isUsed = this.workflow.usedBy[step.id] !== undefined;
    const ifUnsure =
      typeof node.ifUnsure === "function"
        ? node.ifUnsure(step.settings)
        : node.ifUnsure;
    const add = (saved: SavedStep) => {
      // What no step uses is saved, and not held here as well.
      rows.set(saved.itemIndex, isUsed ? saved : { ...saved, output: null });
      if (isUsed) this.held += sizeOf(saved.output);
      if (saved.status !== "waiting") this.counted += 1;
      return saved;
    };
    if (isUsed) {
      for (const { output } of rows.values()) this.held += sizeOf(output);
    }

    const { inFlight } = this.journal;
    if (ifUnsure === "ask") {
      if (inFlight?.stepId === step.id) {
        this.journal.add(
          inFlight.itemIndexes.map((itemIndex) =>
            add(
              row(step.id, {
                itemIndex,
                status: "waiting",
                attempts: (rows.get(itemIndex)?.attempts ?? 0) + 1,
                error: { kind: "unknown", message: MAYBE_SENT },
              }),
            ),
          ),
        );
        this.journal.inFlight = null;
      }
      // A person must say first what happened to these.
      if ([...rows.values()].some(isUnsure)) {
        return { pause: { status: "paused" } };
      }
    }

    const isLeft = (index: number) =>
      (rows.get(index)?.status ?? "waiting") === "waiting";
    let left = arriving.map((_, index) => index).filter(isLeft);
    // Refused before the first send. Otherwise the owner would shorten the list,
    // run it again, and send the first thousands twice.
    if (this.counted + left.length > settings.stepsPerRun) {
      return this.failTooLong(step.id);
    }
    while (left.length > 0) {
      this.refuseTooMuch();
      const group = left.slice(0, atOnce);
      this.journal.inFlight = { stepId: step.id, itemIndexes: group };
      await this.journal.save();
      const haltNow = this.haltNow();
      if (haltNow) {
        this.journal.inFlight = null;
        return haltNow;
      }

      const groupStartedAt = new Date();
      const result = await callNode(ready, group, this.context);
      const finishedAt = new Date();
      const failures = new Map(result.failed.map((item) => [item.index, item]));
      const triesOf = (index: number) => (rows.get(index)?.attempts ?? 0) + 1;

      const again: FailedCall[] = [];
      let needsPerson = false;
      const results = await Promise.all(
        group.map(async (index): Promise<SavedStep> => {
          const common = {
            itemIndex: index,
            attempts: triesOf(index),
            startedAt: groupStartedAt,
          };
          const failure = failures.get(index);
          if (!failure) {
            const given = result.given.filter(({ from }) => from[0] === index);
            const items = given.map(({ data }) => data);
            return row(step.id, {
              ...common,
              status: "succeeded",
              output: await inFull(items, step.id, this.files),
              origins: given.map(({ from }) => originsOf(from, ready)),
              branches: node.branches
                ? given.map(({ branch }) => branch)
                : null,
              finishedAt,
            });
          }
          const { kind } = failure.failure;
          const asks =
            kind === "sign-in-expired" ||
            (kind === "unknown" && ifUnsure === "ask");
          const triesAgain =
            canRetry(failure) && common.attempts < settings.triesPerStep;
          if (asks) needsPerson = true;
          else if (triesAgain) again.push(failure);
          const isOver = !asks && !triesAgain;
          return row(step.id, {
            ...common,
            // Nothing was tried yet if the app refused the sign-in.
            attempts: common.attempts - (kind === "sign-in-expired" ? 1 : 0),
            status: isOver ? "failed" : "waiting",
            error: savedError(failure),
            failedSettings: failure.settings,
            finishedAt: isOver ? finishedAt : null,
          });
        }),
      );
      // From here on, the outcome of the group is known. No `await` between
      // these lines, so that one save writes all of it.
      this.journal.inFlight = null;
      this.journal.add(results.map(add), result.extras);

      if (needsPerson) return { pause: { status: "paused" } };
      if (result.isStop) {
        await this.recordWrite(ready, rows, startedAt);
        return { end: "finished" };
      }
      left = left.filter(isLeft);
      if (again.length > 0) {
        const tries = Math.max(
          ...again.map(({ index }) => rows.get(index)?.attempts ?? 1),
        );
        const delay = this.delayFor(again, tries);
        const wakeAt = new Date(Date.now() + delay);
        if (delay <= settings.longestWaitInPlaceMs) await this.journal.save();
        if (!(await this.waitInPlace(delay))) {
          return { pause: { status: "queued", wakeAt } };
        }
      }
    }

    await this.recordWrite(ready, rows, startedAt);
    await this.journal.save();
    return null;
  }

  /** Saves the row of a whole `write`, once each of its items has its own. */
  private async recordWrite(
    { step, node, arriving }: ReadyStep,
    rows: Map<number, SavedStep>,
    startedAt: Date,
  ): Promise<void> {
    this.refuseTooMuch();
    const items = [...rows.values()]
      .filter(({ itemIndex }) => itemIndex !== WHOLE_STEP)
      .sort((a, b) => a.itemIndex - b.itemIndex);
    const sent = items.filter(({ status }) => status === "succeeded");
    const failed = items.filter(({ status }) => status === "failed");
    const result = {
      origins: sent.flatMap(({ origins }) => origins ?? []),
      branches: node.branches
        ? sent.flatMap(({ branches }) => branches ?? [])
        : null,
    };
    const [status, error] = verdict(
      failed.map(({ itemIndex, error }) => ({
        index: itemIndex,
        failure: { kind: error?.kind ?? "permanent" } as FailedCall["failure"],
        message: error?.message ?? "",
        settings: null,
      })),
      arriving.length,
    );
    this.journal.add([
      row(step.id, {
        status,
        // The items' own rows hold what they gave.
        output: { kind: "sample", items: [], count: result.origins.length },
        ...result,
        attempts: 1,
        error,
        startedAt: items.reduce(
          (first, { startedAt: at }) => (at && at < first ? at : first),
          startedAt,
        ),
        finishedAt: new Date(),
      }),
    ]);
    this.counted += 1;
    this.noteFailures({ status, error });
    if (status === "succeeded") {
      const isUsed = this.workflow.usedBy[step.id] !== undefined;
      const outputs = sent.map(({ output }) => output);
      const kept = isUsed
        ? await Promise.all(
            outputs.map((output) => readItems(output, this.files)),
          )
        : [];
      this.outputs.set(step.id, { items: kept.flat(), ...result });
    }
  }

  // ---------------------------------------------------- Waiting and leaving

  /** Whether the run must stop here, between two steps or two groups. */
  private haltNow(): Halt | null {
    if (this.journal.stopRequested) return { end: "stopped" };
    if (this.engine.stopping.aborted) return handBack();
    return null;
  }

  private delayFor(again: FailedCall[], tries: number): number {
    const asked = again.map(({ failure }) =>
      failure.kind === "busy" ? failure.retryAfterMs : 0,
    );
    const { firstRetryMs } = this.engine.settings;
    return retryDelay(tries, firstRetryMs, Math.max(...asked));
  }

  /**
   * Waits here if the delay is short. Returns false when the run should give up
   * its place instead, because the delay is long or the worker is stopping.
   */
  private async waitInPlace(delay: number): Promise<boolean> {
    const { settings, stopping } = this.engine;
    if (delay > settings.longestWaitInPlaceMs) return false;
    await sleep(delay, AbortSignal.any([stopping, this.context.cut]));
    this.context.cut.throwIfAborted();
    return !stopping.aborted;
  }

  /** Lets other runs and timers have a turn, and saves at least every second. */
  private async breathe(): Promise<void> {
    await this.journal.saveIfDue();
    if (Date.now() - this.lastBreath >= 10) {
      await new Promise((resolve) => setImmediate(resolve));
      this.lastBreath = Date.now();
    }
    this.context.cut.throwIfAborted();
  }

  private async leave(halt: Halt, split: RunEnd["split"] = []): Promise<void> {
    if ("pause" in halt) return this.journal.pause(halt.pause);
    await this.journal.finish({
      status:
        halt.end === "finished" ? this.finalStatus(split.length > 0) : halt.end,
      split,
    });
  }

  /**
   * One run for each item of each split. They are made in the statement that ends
   * this run, so a crash makes none or all of them.
   */
  private runsToMake(): RunEnd["split"] {
    return [...this.splits].flatMap((stepId) =>
      (this.outputs.get(stepId)?.items ?? []).map((data, itemIndex) => ({
        startStepId: stepId,
        itemIndex,
        triggerData: [data],
        duplicateKey: `split:${this.files.runId}:${stepId}:${itemIndex}`,
      })),
    );
  }

  private noteFailures({ status, error }: Pick<SavedStep, "status" | "error">) {
    if (error) this.hasFailures = true;
    if (status === "failed") this.hasFailedStep = true;
  }

  /**
   * A run has failed when nothing got through and all items of some step failed.
   * If each step let some items through, the others ended because there was nothing
   * to do for them, such as rows that were seen before. Then the run did its work,
   * and one bad item in a list must not pause the workflow.
   */
  private finalStatus(hasSplit: boolean): RunEnd["status"] {
    if (!this.hasFailures) return "succeeded";
    if (hasSplit || !this.hasFailedStep) return "done_with_errors";
    const someGotThrough = this.plan.some((planned) => {
      const output = this.outputs.get(planned.step.id);
      const isStart = planned.step.id === this.loaded.startStepId;
      return !isStart && output && reachedAnEnd(planned, output);
    });
    return someGotThrough ? "done_with_errors" : "failed";
  }

  private failTooLong(stepId: string): Halt {
    return this.failStep(
      stepId,
      `This run passed the limit of ${this.engine.settings.stepsPerRun} steps and sent items`,
    );
  }

  /** Ends the whole run at this step, for a reason that no retry can change. */
  private failStep(stepId: string, message: string): Halt {
    this.journal.add([
      row(stepId, {
        status: "failed",
        error: { kind: "permanent", message },
        startedAt: new Date(),
        finishedAt: new Date(),
      }),
    ]);
    return { end: "failed" };
  }

  private async failAt(
    planned: PlannedStep | undefined,
    message: string,
  ): Promise<void> {
    this.failSending(message);
    if (planned) this.failStep(planned.step.id, message);
    await this.leave({ end: "failed" });
  }

  /** Whatever was being sent keeps its own row, because it may have arrived. */
  private failSending(message: string) {
    const { inFlight } = this.journal;
    if (!inFlight) return;
    this.journal.add(
      inFlight.itemIndexes.map((itemIndex) =>
        row(inFlight.stepId, {
          itemIndex,
          status: "failed",
          error: { kind: "unknown", message },
        }),
      ),
    );
    this.journal.inFlight = null;
  }
}

const MAYBE_SENT =
  "The worker stopped while this was being sent, so it may or may not have arrived";

/** The saved rows of each step, by the place of the item. */
type SavedRows = Map<string, Map<number, SavedStep>>;

function byStep(steps: SavedStep[]): SavedRows {
  const saved: SavedRows = new Map();
  for (const step of steps) {
    const rows = saved.get(step.stepId) ?? new Map();
    saved.set(step.stepId, rows.set(step.itemIndex, step));
  }
  return saved;
}

const handBack = (): Halt => ({
  pause: { status: "queued", wakeAt: new Date() },
});

const isKind = (kind: SavedError["kind"]) => (item: FailedCall) =>
  item.failure.kind === kind;

/** `unknown` only reaches this for a `write` that may be sent twice. */
const canRetry = ({ failure: { kind } }: FailedCall) =>
  kind === "busy" || kind === "temporary" || kind === "unknown";

/** Sent, perhaps, by a `write` that asks a person when nobody knows. */
const isUnsure = ({ status, error }: SavedStep) =>
  status === "waiting" && error?.kind === "unknown";

const originsOf = (from: number[], { arriving }: ReadyStep): ItemOrigin[] =>
  from.flatMap((index) => {
    const origin = arriving[index];
    return origin ? [origin] : [];
  });

/** A step fails only when all of its items did. */
function verdict(
  failed: FailedCall[],
  outOf: number,
): ["succeeded" | "failed", SavedError | null] {
  const [first] = failed;
  if (!first) return ["succeeded", null];
  const error = savedError(first);
  if (outOf > 1) {
    error.message = `${failed.length} of ${outOf} items failed. The first one: ${error.message}`;
  }
  return [failed.length >= outOf ? "failed" : "succeeded", error];
}

function row(
  stepId: string,
  values: Partial<Omit<SavedStep, "failedSettings">> & {
    failedSettings?: JsonObject | null;
  },
): SavedStep {
  return {
    stepId,
    itemIndex: WHOLE_STEP,
    status: "succeeded",
    output: null,
    origins: null,
    branches: null,
    attempts: 1,
    error: null,
    startedAt: null,
    finishedAt: null,
    waitedFor: null,
    ...values,
    failedSettings: values.failedSettings ?? null,
  };
}
