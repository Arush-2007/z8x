import type { InFlight, ResourceChange } from "../contracts/items";
import type {
  RunClaim,
  RunEnd,
  RunPause,
  RunSave,
  RunStore,
  SaveAnswer,
  SavedStep,
} from "../contracts/run-store";
import type { EngineSettings } from "./settings";
import { sleep } from "./time";

/** This worker no longer holds the run, so it must not write anything more. */
export class RunLost extends Error {
  override name = "RunLost";
}

/** What a step gives to be saved together with its result. */
export interface Extras {
  remember: string[];
  changes: ResourceChange[];
  costUsd: number;
}

export const noExtras = (): Extras => ({
  remember: [],
  changes: [],
  costUsd: 0,
});

/**
 * Everything one run has to save. Results wait here in memory, and each save
 * writes all of them in one statement. A save also renews the claim, so there is
 * one at least every second, even when there is nothing new.
 */
export class Journal {
  /** Aborted when the worker loses the run, with the reason. */
  readonly lost: AbortSignal;
  stopRequested = false;
  /** What is being sent. The next save writes it, together with the results so far. */
  inFlight: InFlight | null = null;

  private readonly losing = new AbortController();
  private steps = new Map<string, SavedStep>();
  private remember: RunSave["remember"] = [];
  private changes: ResourceChange[] = [];
  private costUsd = 0;
  private countedUntil = Date.now();
  private lastSaveAt = Date.now();
  /** Saves go one after another, because each one says what is being sent. */
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private readonly timer: NodeJS.Timeout;

  constructor(
    private readonly runs: RunStore,
    private readonly claim: RunClaim,
    private readonly settings: EngineSettings,
    /** When the claim was last known to be ours. */
    private heldSince: number,
  ) {
    this.lost = this.losing.signal;
    this.timer = setInterval(() => {
      if (this.waiting === 0) this.save().catch(() => {});
    }, settings.saveEveryMs);
  }

  /** Adds results to the next save. All of one call are saved together. */
  add(steps: SavedStep[], extras: Extras = noExtras()) {
    for (const step of steps) {
      this.steps.set(`${step.stepId} ${step.itemIndex}`, step);
    }
    const stepId = steps[0]?.stepId;
    if (stepId && extras.remember.length > 0) {
      this.remember.push({ stepId, keys: extras.remember });
    }
    this.changes.push(...extras.changes);
    this.costUsd += extras.costUsd;
  }

  /** Throws `RunLost` if another worker has the run now. */
  save(): Promise<void> {
    return this.write((save) =>
      this.runs.saveResults(this.claim, save, {
        claimForMs: this.settings.claimForMs,
      }),
    );
  }

  /** Saves if the last one was too long ago, for work that never pauses. */
  async saveIfDue(): Promise<void> {
    if (Date.now() - this.lastSaveAt >= this.settings.saveEveryMs) {
      await this.save();
    }
  }

  /**
   * Makes sure the claim did not run out, for example while the whole program
   * was frozen. Called right before anything is sent.
   */
  async ensureHeld(): Promise<void> {
    if (Date.now() - this.heldSince > this.settings.claimForMs) {
      await this.save();
    }
    this.lost.throwIfAborted();
  }

  async pause(pause: RunPause): Promise<void> {
    this.close();
    await this.write((save) =>
      this.runs.saveResults(this.claim, save, { pause }),
    );
  }

  async finish(end: RunEnd): Promise<void> {
    this.close();
    await this.write((save) => this.runs.finishRun(this.claim, save, end));
  }

  /** Stops the saves that nobody asked for. */
  close() {
    clearInterval(this.timer);
  }

  private write(send: (save: RunSave) => Promise<SaveAnswer>): Promise<void> {
    this.waiting += 1;
    const written = this.queue.then(async () => {
      this.lost.throwIfAborted();
      const answer = await this.sendUntilAnswered(send, this.take());
      if (!answer.held) this.lose("Another worker has taken the run");
      if (answer.stopRequested) this.stopRequested = true;
    });
    this.queue = written
      .catch(() => {})
      .finally(() => {
        this.waiting -= 1;
      });
    return written;
  }

  /** Empties the journal into one save. */
  private take(): RunSave {
    const now = Date.now();
    const save: RunSave = {
      steps: [...this.steps.values()],
      inFlight: this.inFlight,
      remember: this.remember,
      changes: this.changes,
      costUsd: this.costUsd,
      activeMs: Math.max(0, now - this.countedUntil),
    };
    this.steps = new Map();
    this.remember = [];
    this.changes = [];
    this.costUsd = 0;
    this.countedUntil = now;
    this.lastSaveAt = now;
    return save;
  }

  /**
   * Tries again while the database cannot be reached, as long as the claim
   * lasts. Letting go sooner would leave a send with an unknown outcome, and a
   * person would have to look at it. If only the answer was lost, the second
   * save repeats the first: rows stay the same, but the cost is counted twice.
   */
  private async sendUntilAnswered(
    send: (save: RunSave) => Promise<SaveAnswer>,
    save: RunSave,
  ): Promise<SaveAnswer> {
    for (let delay = 100; ; delay = Math.min(delay * 2, 2_000)) {
      const startedAt = Date.now();
      try {
        const answer = await send(save);
        if (answer.held) this.heldSince = startedAt;
        return answer;
      } catch (error) {
        if (Date.now() - this.heldSince > this.settings.claimForMs) {
          console.error(`Run ${this.claim.runId} could not be saved`, error);
          this.lose("The run could not be saved before its claim ran out");
        }
        await sleep(delay);
      }
    }
  }

  private lose(reason: string): never {
    this.close();
    const error = new RunLost(reason);
    this.losing.abort(error);
    throw error;
  }
}
