import type { WorkflowDraft } from "@z8x/core/contracts";
import { fingerprint } from "./fingerprint";
import { Value } from "./value";

/** How long after the last change it saves. */
export const SAVE_DELAY_MS = 800;
/** After each failure it waits twice as long, up to the second number. */
const RETRY_MS = [2_000, 30_000] as const;
/** The browser sends at most 64 kB after a page has closed, all together. */
const MOST_AFTER_CLOSING = 60_000;

/** How much this page is sending that goes on after it has closed. */
export interface OnItsWay {
  bytes: number;
}
const onItsWayInThisPage: OnItsWay = { bytes: 0 };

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
  /**
   * Fingerprints of the older drafts that this tab sent without getting an answer.
   * If one of them is what is saved now, this draft may replace it.
   */
  unanswered: string[];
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
  /** Saves that `leave` sent beside another one. They matter if the page stays. */
  private leaving: Promise<void> | null = null;
  /** The newest changes that are on their way even if the page closes. */
  private leavingChanges = 0;
  /** What was sent and may be saved, although no answer said so. Oldest first. */
  private readonly unanswered = new Set<WorkflowDraft>();
  private readonly onItsWay: OnItsWay;
  private waiting: { changes: number; done: (isSaved: boolean) => void }[] = [];

  constructor(
    private readonly options: {
      revision: number;
      /** The newest draft. */
      draft: () => WorkflowDraft;
      /** Throws when no answer came. */
      send: (request: SaveRequest) => Promise<SaveAnswer<Saved>>;
      onSaved: (saved: Saved) => void;
      onItsWay?: OnItsWay;
    },
  ) {
    this.newestRevision = options.revision;
    this.onItsWay = options.onItsWay ?? onItsWayInThisPage;
  }

  /** The revision that was saved last. */
  get revision(): number {
    return this.newestRevision;
  }

  get hasUnsaved(): boolean {
    return this.savedChanges < this.changes;
  }

  /**
   * How much closing the page now would send. Infinite when it cannot be saved,
   * such as without a connection.
   */
  get bytesToLeave(): number {
    if (this.hasStopped || !this.hasUnsaved || this.isLeaving) return 0;
    if (this.state.get().kind !== "saving") return Number.POSITIVE_INFINITY;
    return bytesOf(this.options.draft());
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

  /**
   * The page is closing, or may be closed without another word. Nothing can be
   * awaited any more, so the newest draft goes out beside a save on its way. The
   * server takes them in any order, and never over the work of another tab.
   */
  leave(): void {
    if (this.hasStopped || !this.hasUnsaved || this.isLeaving) return;
    const { changes, onItsWay } = this;
    const draft = this.options.draft();
    const bytes = bytesOf(draft);
    if (onItsWay.bytes + bytes >= MOST_AFTER_CLOSING) {
      // `wouldLose` has asked the person. All that is left is to try.
      this.saveNow();
      return;
    }
    onItsWay.bytes += bytes;
    const sent = this.send(this.requestFor(draft, { keepalive: true }))
      .then(
        (answer) => {
          if (answer.result === "saved") this.noteSaved(changes, answer);
        },
        () => {},
      )
      .finally(() => {
        onItsWay.bytes -= bytes;
      });
    this.leavingChanges = changes;
    const all = Promise.all([this.leaving, sent]).then(() => {
      if (this.leaving !== all) return;
      this.leaving = null;
      this.leavingChanges = 0;
    });
    this.leaving = all;
    // If the page stays, this looks at what came of it.
    this.saveNow();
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

  /** Whether the newest changes arrive even if the page closes now. */
  private get isLeaving(): boolean {
    return this.leavingChanges === this.changes;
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
    while (this.leaving) await this.leaving;
    if (!this.hasUnsaved) return;
    const changes = this.changes;
    if (this.failures === 0) this.state.set({ kind: "saving" });
    const request = this.requestFor(this.options.draft(), { keepalive: false });
    const answer = await this.sendUntilAnswered(request);
    if (answer.result === "saved") {
      this.noteSaved(changes, answer);
      this.tellWaiting();
      return;
    }
    // A newer draft that `leave` sent may have overtaken this one.
    while (this.leaving) await this.leaving;
    if (this.savedChanges >= changes) return;
    if (
      answer.result === "outdated" &&
      [...this.unanswered].at(-1) !== request.draft
    ) {
      // Perhaps, but its answer was lost. The next save finds out.
      this.isDue = true;
      return;
    }
    if (answer.result !== "refused") {
      this.stop({ kind: answer.result });
    } else if (this.changes === changes) {
      // The next change may put it right.
      this.state.set({ kind: "refused", message: answer.message });
    }
  }

  private noteSaved(
    changes: number,
    { revision, saved }: { revision: number; saved: Saved },
  ): void {
    // An older draft that was answered later says nothing new.
    if (revision <= this.newestRevision && changes <= this.savedChanges) return;
    this.newestRevision = Math.max(this.newestRevision, revision);
    this.savedChanges = Math.max(this.savedChanges, changes);
    this.state.set({ kind: this.hasUnsaved ? "saving" : "saved" });
    this.options.onSaved(saved);
  }

  /** The draft becomes the newest one that was sent. */
  private requestFor(
    draft: WorkflowDraft,
    { keepalive }: { keepalive: boolean },
  ): SaveRequest {
    this.unanswered.delete(draft);
    const unanswered = [...this.unanswered].map(fingerprint);
    this.unanswered.add(draft);
    return { draft, revision: this.revision, unanswered, keepalive };
  }

  /** Sends a draft once. Throws when no answer came. */
  private async send(request: SaveRequest): Promise<SaveAnswer<Saved>> {
    const answer = await this.options.send(request);
    if (answer.result === "saved") {
      // Older ones can no longer replace it.
      for (const draft of this.unanswered) {
        this.unanswered.delete(draft);
        if (draft === request.draft) break;
      }
    } else if (answer.result === "refused") {
      this.unanswered.delete(request.draft);
    }
    return answer;
  }

  /**
   * Sends the same request until an answer comes. An earlier try may have saved
   * it, and the server then says so.
   */
  private async sendUntilAnswered(
    request: SaveRequest,
  ): Promise<Exclude<SaveAnswer<Saved>, { result: "signed-out" }>> {
    for (;;) {
      const answer = await this.send(request).catch(() => null);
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
}

/** Whether closing the page now would lose something. */
export function wouldLose(
  savers: Pick<Saver<unknown>, "bytesToLeave">[],
  onItsWay = onItsWayInThisPage,
): boolean {
  const bytes = savers.reduce((sum, saver) => sum + saver.bytesToLeave, 0);
  return bytes > 0 && onItsWay.bytes + bytes >= MOST_AFTER_CLOSING;
}

const bytesOf = (draft: WorkflowDraft) =>
  new Blob([JSON.stringify(draft)]).size;
