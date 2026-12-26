import type { WorkflowDraft } from "@z8x/core/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type SavedAnswer, sendDraft } from "./save-draft";
import { type EditorPage, EditorSession } from "./session";

vi.mock("./save-draft", () => ({ sendDraft: vi.fn() }));
const send = vi.mocked(sendDraft);

const draftOf = (text: string, x = 0): WorkflowDraft => ({
  inputs: [],
  steps: [
    {
      id: "a",
      name: "A",
      type: "format-text",
      version: 1,
      connectionId: null,
      settings: { text },
    },
  ],
  lines: [],
  layout: { a: { x, y: 0 } },
});
const nothingWrong = { problems: [], branches: {}, needsEvent: null };
const pageOf = (change: Partial<EditorPage> = {}): EditorPage => ({
  workflowId: "w",
  name: "Unpaid bills",
  draft: draftOf("one"),
  revision: 3,
  isPublished: true,
  hasChanges: false,
  pause: { pausedAt: null, pauseReason: null, planEnd: null },
  events: null,
  check: nothingWrong,
  readAt: 100,
  ...change,
});
const saved = (revision: number, change: Partial<SavedAnswer> = {}) => ({
  result: "saved" as const,
  revision,
  saved: { hasChanges: true, ...nothingWrong, ...change },
});

beforeEach(() => {
  send.mockReset();
  send.mockImplementation(async (_, { revision }) => saved(revision + 1));
});

describe("publishing", () => {
  it("saves first, and publishes exactly that revision", async () => {
    const session = new EditorSession(pageOf());
    session.commit(draftOf("two"));
    expect(session.publication.get().hasChanges).toBe(true);
    const act = vi.fn(async () => ({ result: "published" }));
    await session.publish(act);
    expect(send).toHaveBeenCalledOnce();
    expect(act).toHaveBeenCalledExactlyOnceWith(4);
    expect(session.publication.get()).toEqual({
      isPublished: true,
      hasChanges: false,
    });
  });

  it("still offers Publish when something changed in the meantime", async () => {
    const session = new EditorSession(pageOf());
    session.commit(draftOf("two"));
    await session.publish(async () => {
      session.commit(draftOf("three"));
      return { result: "published" };
    });
    expect(session.publication.get().hasChanges).toBe(true);
  });

  it("starts again when this tab saved while it was published", async () => {
    const session = new EditorSession(pageOf());
    const act = vi.fn(async (revision: number) => {
      if (revision > 3) return { result: "published" };
      session.commit(draftOf("two"));
      await session.saver.flush();
      return { result: "outdated" as const, revision: 4 };
    });
    expect(await session.publish(act)).toEqual({ result: "published" });
    expect(act.mock.calls).toEqual([[3], [4]]);
  });

  it("stops saving when another tab saved first", async () => {
    const session = new EditorSession(pageOf());
    await session.publish(async () => ({ result: "outdated", revision: 9 }));
    expect(session.saver.state.get()).toEqual({ kind: "outdated" });
  });

  it("does nothing when the changes cannot be saved", async () => {
    vi.useFakeTimers();
    send.mockRejectedValue(new Error("offline"));
    const session = new EditorSession(pageOf());
    session.commit(draftOf("two"));
    const act = vi.fn();
    expect(await session.publish(act)).toHaveProperty("problem");
    expect(act).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe("changes", () => {
  it("moving a step is saved, but is nothing to publish", async () => {
    const session = new EditorSession(pageOf());
    session.commit(draftOf("one", 40));
    expect(session.publication.get().hasChanges).toBe(false);
    expect(session.saver.hasUnsaved).toBe(true);
    send.mockResolvedValue(saved(4, { hasChanges: false }));
    await session.saver.flush();
    expect(session.publication.get().hasChanges).toBe(false);
  });

  it("what names the runs is something to publish, and can be undone", () => {
    const session = new EditorSession(pageOf());
    const runName = { stepId: "a", path: "text" };
    session.commit({ ...session.draft, runName });
    expect(session.publication.get().hasChanges).toBe(true);
    expect(session.undo()?.runName).toBeUndefined();
    expect(session.redo()?.runName).toEqual(runName);
  });

  it("the settings of a step are saved at once", () => {
    const session = new EditorSession(pageOf());
    session.saveNextAtOnce();
    session.commit(draftOf("two"));
    expect(send).toHaveBeenCalledOnce();
  });

  it("keeps the name of a step that was deleted", () => {
    const session = new EditorSession(pageOf());
    session.commit({ inputs: [], steps: [], lines: [], layout: {} });
    expect(session.usedNames).toContain("A");
  });
});

describe("a page that comes again", () => {
  it("an old copy never replaces newer work", async () => {
    const session = new EditorSession(pageOf());
    session.commit(draftOf("two"));
    await session.saver.flush();
    expect(session.isNewerThan(pageOf())).toBe(true);
    session.update(pageOf({ name: "Old", readAt: 50 }));
    expect(session.name.get()).toBe("Unpaid bills");
  });

  it("a newer draft of another tab wins", () => {
    const session = new EditorSession(pageOf());
    expect(session.isNewerThan(pageOf({ revision: 4 }))).toBe(false);
  });

  it("a plan that goes on again changes nothing about a pause", () => {
    const pausedAt = new Date();
    const planEnd = { at: new Date(), timeZone: "UTC" };
    const pause = { pausedAt, pauseReason: "person", planEnd };
    const session = new EditorSession(pageOf({ pause }));
    session.showPlanEnd(null);
    expect(session.pause.get()).toEqual({ ...pause, planEnd: null });
  });

  it("takes over a new name and a pause", () => {
    const session = new EditorSession(pageOf());
    const pause = {
      pausedAt: new Date(),
      pauseReason: "failures",
      planEnd: null,
    };
    session.update(pageOf({ name: "New", pause, readAt: 200 }));
    expect(session.name.get()).toBe("New");
    expect(session.pause.get()).toBe(pause);
  });
});
