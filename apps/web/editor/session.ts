import type { KeptEvents, PauseState, PlanEnd } from "@z8x/adapters/postgres";
import type { WorkflowDraft } from "@z8x/core/contracts";
import type { DraftProblem } from "@z8x/core/references";
import type { Outcome } from "../workflows/actions";
import type { NotReady } from "./actions";
import type { EditorCheck } from "./check";
import { fromDraft, isSameWork, toDraft } from "./lib/draft";
import * as history from "./lib/history";
import { Saver, wouldLose } from "./lib/saver";
import { type Branch, type ShownCheck, withCheck } from "./lib/shown-check";
import { Value } from "./lib/value";
import { type SavedAnswer, sendDraft } from "./save-draft";
import type { StepStates } from "./step-states";

/** What the page reads from the database. */
export interface EditorPage {
  workflowId: string;
  name: string;
  draft: WorkflowDraft;
  revision: number;
  isPublished: boolean;
  hasChanges: boolean;
  pause: Pause;
  /** Events that arrived while it was stopped, and that wait for a person. */
  events: KeptEvents | null;
  check: EditorCheck;
  /** The server's clock when it read this. */
  readAt: number;
}

export interface Pause extends PauseState {
  /** When the plan ended, if it did. Nothing runs then either. */
  planEnd: PlanEnd | null;
}

/**
 * Everything the editor knows about one open workflow, apart from the canvas,
 * which React Flow keeps. It lives on when the person goes to another page, so
 * that the last changes are still saved and the way back finds the newest draft.
 */
export class EditorSession {
  readonly workflowId: string;
  readonly name: Value<string>;
  readonly history: Value<history.HistoryState>;
  readonly check: Value<ShownCheck>;
  readonly publication: Value<{ isPublished: boolean; hasChanges: boolean }>;
  readonly pause: Value<Pause>;
  readonly events: Value<KeptEvents | null>;
  readonly stepStates = new Value<StepStates>({});
  /** Why publishing or starting was refused, until the person closes it. */
  readonly refusal = new Value<{
    title: string;
    problems: DraftProblem[];
  } | null>(null);
  readonly saver: Saver<SavedAnswer>;

  /** Every name since the page opened. Undoing can bring a deleted step back. */
  readonly usedNames = new Set<string>();
  /** Looks at the canvas once more, such as before the page closes. */
  readCanvas: () => void = () => {};

  private readAt: number;
  private isUrgent = false;
  /** Counts the changes that publishing would make public. */
  private workChanges = 0;

  constructor(page: EditorPage) {
    // As the canvas gives it back, so that opening a workflow is no change.
    const { nodes, edges } = fromDraft(page.draft);
    const draft = toDraft(nodes, edges, page.draft);
    this.workflowId = page.workflowId;
    this.readAt = page.readAt;
    this.name = new Value(page.name);
    this.history = new Value(history.startHistory(draft));
    this.check = new Value(withCheck(null, page.check));
    this.publication = new Value({
      isPublished: page.isPublished,
      hasChanges: page.hasChanges,
    });
    this.pause = new Value(page.pause);
    this.events = new Value(page.events);
    this.saver = new Saver({
      revision: page.revision,
      draft: () => this.draft,
      send: (request) => sendDraft(page.workflowId, request),
      onSaved: (answer) => this.onSaved(answer),
    });
    for (const { name } of draft.steps) this.usedNames.add(name);
  }

  /** The draft on the canvas. */
  get draft(): WorkflowDraft {
    return this.history.get().present;
  }

  /** Whether this session is at least as new as what the page read. */
  isNewerThan({ revision }: EditorPage): boolean {
    const { kind } = this.saver.state.get();
    const isLost = kind === "outdated" || kind === "not-found";
    return !isLost && this.saver.revision >= revision;
  }

  /** Takes over what other tabs changed, unless the page is an old copy. */
  update(page: EditorPage): void {
    if (page.readAt <= this.readAt) return;
    this.readAt = page.readAt;
    this.name.set(page.name);
    this.pause.set(page.pause);
    this.events.set(page.events);
    if (this.saver.hasUnsaved || page.revision !== this.saver.revision) return;
    this.publication.set({
      isPublished: page.isPublished,
      hasChanges: page.hasChanges,
    });
  }

  /** What the server says after somebody paused or resumed the workflow. */
  showPause({
    pause,
    events,
  }: Pick<EditorPage, "events"> & {
    pause: PauseState;
  }): void {
    this.pause.set({ ...this.pause.get(), ...pause });
    this.events.set(events);
  }

  showPlanEnd(planEnd: PlanEnd | null): void {
    this.pause.set({ ...this.pause.get(), planEnd });
  }

  /** The boxes as they are after the next change. */
  private nextBoxes: WorkflowDraft["boxes"] | null = null;

  /** What a draft has besides the canvas. */
  get others(): Pick<WorkflowDraft, "inputs" | "runName" | "boxes"> {
    const { draft, nextBoxes } = this;
    return nextBoxes ? { ...draft, boxes: nextBoxes } : draft;
  }

  /** Puts a new step in a box. Call it before the canvas shows the step. */
  joinBox(step: string, boxId: string): void {
    this.nextBoxes = this.draft.boxes?.map((box) =>
      box.id === boxId ? { ...box, steps: [...box.steps, step] } : box,
    );
  }

  changeBoxes(boxes: WorkflowDraft["boxes"]): void {
    this.readCanvas();
    this.commit({ ...this.draft, boxes: boxes?.length ? boxes : undefined });
  }

  /** Records what the canvas shows now, and saves it a moment later. */
  commit(draft: WorkflowDraft): void {
    this.nextBoxes = null;
    this.show(history.commit(this.history.get(), draft));
  }

  /** The next change is saved at once. Closing a settings panel makes one. */
  saveNextAtOnce(): void {
    this.isUrgent = true;
  }

  /** The draft that the canvas has to show now, or null if there is none. */
  undo(): WorkflowDraft | null {
    return this.show(history.undo(this.history.get()));
  }

  redo(): WorkflowDraft | null {
    return this.show(history.redo(this.history.get()));
  }

  /** A step that is not saved yet has no checked branches of its own. */
  setBranches(added: Record<string, Branch[]>): void {
    const check = this.check.get();
    this.check.set({ ...check, branches: { ...added, ...check.branches } });
  }

  /**
   * Saves everything, and then does something with exactly that revision. If the
   * person changes more in between, it starts again.
   */
  async whenSaved<Done extends { result: string }>(
    act: (revision: number) => Promise<Outcome<Done | NotReady>>,
  ): Promise<Outcome<Done | NotReady>> {
    for (;;) {
      if (!(await this.saver.flush())) {
        return {
          problem:
            "Your last changes could not be saved, so nothing was done. Try again when they are.",
        };
      }
      if (this.saver.hasUnsaved) continue;
      const { revision } = this.saver;
      const answer = await act(revision);
      if (!("result" in answer) || answer.result !== "outdated") return answer;
      // Unless this tab saved again in the meantime, another one did.
      if (this.saver.hasUnsaved || this.saver.revision !== revision) continue;
      this.saver.stopAsOutdated();
      return answer;
    }
  }

  /** Publishes what the canvas shows. */
  async publish(
    act: (revision: number) => Promise<Outcome<{ result: string } | NotReady>>,
  ): Promise<Outcome<{ result: string } | NotReady>> {
    let published = 0;
    const answer = await this.whenSaved((revision) => {
      published = this.workChanges;
      return act(revision);
    });
    if ("result" in answer && answer.result === "published") {
      this.publication.set({
        isPublished: true,
        hasChanges: this.workChanges !== published,
      });
    }
    return answer;
  }

  private show(next: history.HistoryState): WorkflowDraft | null {
    const before = this.history.get();
    if (next === before) return null;
    this.history.set(next);
    for (const { name } of next.present.steps) this.usedNames.add(name);
    if (!isSameWork(before.present, next.present)) {
      this.workChanges++;
      this.publication.set({ ...this.publication.get(), hasChanges: true });
    }
    this.saver.change();
    if (this.isUrgent) {
      this.isUrgent = false;
      void this.saver.flush();
    }
    return next.present;
  }

  private onSaved({ hasChanges, ...check }: SavedAnswer): void {
    this.check.set(withCheck(this.check.get(), check));
    // Otherwise the next answer tells.
    if (this.saver.hasUnsaved) return;
    const publication = this.publication.get();
    if (publication.hasChanges !== hasChanges) {
      this.publication.set({ ...publication, hasChanges });
    }
  }
}

/** The workflows that this tab has opened since it was loaded. */
const sessions = new Map<string, EditorSession>();

/**
 * The session of a workflow. Going back in the browser gives the page as it was
 * read the first time, so an older page never replaces a newer session.
 */
export function openSession(page: EditorPage): EditorSession {
  // The server draws for many people, and must not keep anything.
  if (typeof window === "undefined") return new EditorSession(page);
  if (sessions.size === 0) saveBeforeClosing();
  const known = sessions.get(page.workflowId);
  if (known?.isNewerThan(page)) {
    known.update(page);
    return known;
  }
  const session = new EditorSession(page);
  sessions.set(page.workflowId, session);
  return session;
}

function saveBeforeClosing() {
  const each = (act: (session: EditorSession) => void) => () => {
    for (const session of sessions.values()) act(session);
  };
  const leave = each((session) => {
    session.readCanvas();
    session.saver.leave();
  });
  window.addEventListener("pagehide", leave);
  // On a phone, a page in the background may be closed without another word.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") leave();
    else each(({ saver }) => saver.retry())();
  });
  window.addEventListener(
    "online",
    each(({ saver }) => saver.retry()),
  );
  window.addEventListener("beforeunload", (event) => {
    if (wouldLose([...sessions.values()].map(({ saver }) => saver))) {
      event.preventDefault();
    }
  });
}
