import type { WorkflowDraft } from "@z8x/core/contracts";
import { Value } from "./value";

/** How long after the last change it saves. */
export const SAVE_DELAY_MS = 800;
/** After each failure it waits twice as long, up to the second number. */
const RETRY_MS = [2_000, 30_000] as const;
/** The browser sends at most 64 kB after a page has closed. */
const MOST_AFTER_CLOSING = 60_000;

export type SaveState =
  | { kind: "saved" }
  /** Something is not saved yet. It will be in a moment. */
  | { kind: "saving" }
  /** No answer. It keeps trying. */
  | { kind: "retrying" }
  /** The session ended. It keeps trying, because they may sign in elsewhere. */
  | { kind: "signed-out" }
  /** The server does not take this draft, such as one with too many steps. */
  | { kind: "refused"; message: string }
  /** Another tab saved first. It never saves again. */
  | { kind: "outdated" }
  /** The workflow was deleted. It never saves again. */
  | { kind: "not-found" };

export type SaveAnswer<Saved> =
  | { result: "saved"; revision: number; saved: Saved }
  | { result: "outdated" }
  | { result: "not-found" }
  | { result: "signed-out" }
  | { result: "refused"; message: string };

export interface SaveRequest {
  draft: WorkflowDraft;
  revision: number;
  /** Keep sending after the page has closed. */
  keepalive: boolean;
}

/**
 * Saves the draft while a person works: one save at a time, and always the
 * newest draft. It knows nothing of React or the canvas.
 */
export class Saver<Saved> {
  readonly state = new Value<SaveState>({ kind: "saved" });

  private newestRevision: number;
  /** Counts the changes, so that a save knows which ones it held. */
  private changes = 0;
  private savedChanges = 0;
  private isDue = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private isWorking = false;
  private failures = 0;
  /** Ends the wait before the next try. */
  private tryNow: (() => void) | null = null;
  /** The save that `leave` sent behind another one, if the page stayed. */
  private following: Promise<void> | null = null;
  private waiting: { changes: number; done: (isSaved: boolean) => void }[] = [];

  constructor(
    private readonly options: {
      revision: number;
      /** The newest draft. */
      draft: () => WorkflowDraft;
      /** Throws when no answer came. */
      send: (request: SaveRequest) => Promise<SaveAnswer<Saved>>;
      onSaved: (saved: Saved) => void;
    },
  ) {
    this.newestRevision = options.revision;
  }

  /** The revision that was saved last. */
  get revision(): number {
    return this.newestRevision;
  }

  get hasUnsaved(): boolean {
    return this.savedChanges < this.changes;
  }

  /** Whether closing the page now would lose something. */
  get wouldLose(): boolean {
    if (!this.hasUnsaved || this.hasStopped) return false;
    return this.state.get().kind !== "saving" || !this.fitsAfterClosing();
  }

  /** Call this after every change. */
  change(): void {
    if (this.hasStopped) return;
    this.changes++;
    if (this.failures === 0) this.state.set({ kind: "saving" });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), SAVE_DELAY_MS);
  }

  /**
   * Saves at once. True when everything up to now is saved, false when the first
   * try fails. It goes on trying after that.
   */
  flush(): Promise<boolean> {
    if (this.hasStopped) return Promise.resolve(false);
    if (!this.hasUnsaved && !this.isWorking) return Promise.resolve(true);
    return new Promise((done) => {
      this.waiting.push({ changes: this.changes, done });
      this.saveNow();
    });
  }

  /** The page is closing. Nothing can be awaited any more. */
  leave(): void {
    if (this.hasStopped || !this.hasUnsaved) return;
    if (!this.isWorking) {
      this.saveNow();
      return;
    }
    // The save on its way does not hold the newest changes. This one follows it.
    const { changes } = this;
    this.following = this.options
      .send({
        draft: this.options.draft(),
        revision: this.failures > 0 ? this.revision : this.revision + 1,
        keepalive: this.fitsAfterClosing(),
      })
      .then(
        (answer) => {
          if (answer.result === "saved") this.noteSaved(changes, answer);
        },
        () => {},
      );
  }

  /** Tries again now, such as when the connection is back. */
  retry(): void {
    this.tryNow?.();
  }

  /** Somebody else changed the workflow, as another answer told. */
  stopAsOutdated(): void {
    this.stop({ kind: "outdated" });
  }

  private get hasStopped(): boolean {
    const { kind } = this.state.get();
    return kind === "outdated" || kind === "not-found";
  }

  private saveNow(): void {
    clearTimeout(this.timer);
    this.isDue = true;
    this.retry();
    void this.work();
  }

  private async work(): Promise<void> {
    if (this.isWorking) return;
    this.isWorking = true;
    while (this.isDue && this.hasUnsaved && !this.hasStopped) {
      this.isDue = false;
      await this.saveOnce();
    }
    this.isWorking = false;
    this.tellWaiting();
  }

  private async saveOnce(): Promise<void> {
    if (this.following) {
      // The browser kept the page after all.
      await this.following;
      this.following = null;
    }
    const changes = this.changes;
    if (this.failures === 0) this.state.set({ kind: "saving" });
    const answer = await this.sendUntilAnswered({
      draft: this.options.draft(),
      revision: this.revision,
      keepalive: this.fitsAfterClosing(),
    });
    switch (answer.result) {
      case "saved":
        this.noteSaved(changes, answer);
        this.options.onSaved(answer.saved);
        this.tellWaiting();
        return;
      case "refused":
        // The next change may put it right.
        if (this.changes === changes) {
          this.state.set({ kind: "refused", message: answer.message });
        }
        return;
      default:
        this.stop({ kind: answer.result });
    }
  }

  private noteSaved(changes: number, { revision }: { revision: number }): void {
    this.newestRevision = Math.max(this.newestRevision, revision);
    this.savedChanges = Math.max(this.savedChanges, changes);
    this.state.set({ kind: this.hasUnsaved ? "saving" : "saved" });
  }

  /**
   * Sends the same draft until an answer comes. It must be the same, because an
   * earlier try may have saved it. The server then says so, but would call
   * another draft outdated.
   */
  private async sendUntilAnswered(
    request: SaveRequest,
  ): Promise<Exclude<SaveAnswer<Saved>, { result: "signed-out" }>> {
    for (;;) {
      const answer = await this.options.send(request).catch(() => null);
      if (answer && answer.result !== "signed-out") {
        this.failures = 0;
        return answer;
      }
      this.state.set({ kind: answer ? "signed-out" : "retrying" });
      const [first, longest] = RETRY_MS;
      const wait = Math.min(first * 2 ** this.failures, longest);
      this.failures++;
      this.tellWaiting({ hasFailed: true });
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, wait);
        this.tryNow = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.tryNow = null;
    }
  }

  private stop(state: SaveState): void {
    clearTimeout(this.timer);
    this.state.set(state);
    this.tellWaiting();
  }

  private tellWaiting({ hasFailed = false } = {}): void {
    const isOver = hasFailed || !this.isWorking || this.hasStopped;
    const still: typeof this.waiting = [];
    for (const wait of this.waiting) {
      if (this.savedChanges >= wait.changes) wait.done(true);
      else if (isOver) wait.done(false);
      else still.push(wait);
    }
    this.waiting = still;
  }

  private fitsAfterClosing(): boolean {
    const { size } = new Blob([JSON.stringify(this.options.draft())]);
    return size < MOST_AFTER_CLOSING;
  }
}
