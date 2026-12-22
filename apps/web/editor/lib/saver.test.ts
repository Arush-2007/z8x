import type { WorkflowDraft } from "@z8x/core/contracts";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  SAVE_DELAY_MS,
  type SaveAnswer,
  type SaveRequest,
  Saver,
} from "./saver";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const draftOf = (text: string): WorkflowDraft => ({
  inputs: [{ name: "text", label: "Text", kind: "text", value: text }],
  steps: [],
  lines: [],
});

/** A saver whose answers the test gives, one after another. */
function setUp() {
  let draft = draftOf("");
  const sent: { text: unknown; revision: number; keepalive: boolean }[] = [];
  const answers: {
    give: (answer: SaveAnswer<string>) => void;
    fail: () => void;
  }[] = [];
  const saved: string[] = [];
  const saver = new Saver<string>({
    revision: 4,
    draft: () => draft,
    send: ({ draft: { inputs }, revision, keepalive }: SaveRequest) => {
      sent.push({ text: inputs[0]?.value, revision, keepalive });
      return new Promise((resolve, reject) => {
        answers.push({ give: resolve, fail: () => reject(new Error("off")) });
      });
    },
    onSaved: (text) => saved.push(text),
  });
  const settle = () => vi.advanceTimersByTimeAsync(0);
  return {
    saver,
    sent,
    saved,
    write(text: string) {
      draft = draftOf(text);
      saver.change();
    },
    async answer(answer: SaveAnswer<string>) {
      answers.shift()?.give(answer);
      await settle();
    },
    async save(revision: number, text = "") {
      await this.answer({ result: "saved", revision, saved: text });
    },
    async fail() {
      answers.shift()?.fail();
      await settle();
    },
    wait: (ms: number) => vi.advanceTimersByTimeAsync(ms),
  };
}

test("it saves once, 0.8 seconds after the last change", async () => {
  const t = setUp();
  t.write("a");
  await t.wait(SAVE_DELAY_MS - 1);
  t.write("ab");
  await t.wait(SAVE_DELAY_MS - 1);
  expect(t.sent).toEqual([]);
  expect(t.saver.state.get()).toEqual({ kind: "saving" });
  await t.wait(1);
  expect(t.sent).toEqual([{ text: "ab", revision: 4, keepalive: true }]);
  await t.save(5, "answer");
  expect(t.saver.state.get()).toEqual({ kind: "saved" });
  expect(t.saver.revision).toBe(5);
  expect(t.saved).toEqual(["answer"]);
});

test("it sends one save at a time, and the newest draft wins", async () => {
  const t = setUp();
  t.write("a");
  await t.wait(SAVE_DELAY_MS);
  t.write("b");
  await t.wait(SAVE_DELAY_MS);
  t.write("c");
  await t.wait(SAVE_DELAY_MS);
  expect(t.sent).toHaveLength(1);
  await t.save(5);
  expect(t.saver.state.get()).toEqual({ kind: "saving" });
  expect(t.sent.slice(1)).toEqual([
    { text: "c", revision: 5, keepalive: true },
  ]);
  await t.save(6);
  expect(t.saver.state.get()).toEqual({ kind: "saved" });
});

test("flushing saves at once and tells when everything is saved", async () => {
  const t = setUp();
  expect(await t.saver.flush()).toBe(true);
  t.write("a");
  const first = vi.fn();
  t.saver.flush().then(first);
  expect(t.sent).toHaveLength(1);
  t.write("b");
  const second = vi.fn();
  t.saver.flush().then(second);
  await t.save(5);
  expect(first).toHaveBeenCalledWith(true);
  expect(second).not.toHaveBeenCalled();
  await t.save(6);
  expect(second).toHaveBeenCalledWith(true);
  // The timers of both changes are over.
  await t.wait(SAVE_DELAY_MS * 2);
  expect(t.sent).toHaveLength(2);
});

test("without an answer it sends the same draft again, then the newest", async () => {
  const t = setUp();
  t.write("a");
  const flushed = t.saver.flush();
  await t.fail();
  expect(await flushed).toBe(false);
  expect(t.saver.state.get()).toEqual({ kind: "retrying" });
  expect(t.saver.wouldLose).toBe(true);
  t.write("b");
  expect(t.saver.state.get()).toEqual({ kind: "retrying" });
  await t.wait(SAVE_DELAY_MS);
  // A change does not wait for the next try.
  expect(t.sent.map(({ text }) => text)).toEqual(["a", "a"]);
  await t.fail();
  await t.wait(3_999);
  expect(t.sent).toHaveLength(2);
  await t.wait(1);
  expect(t.sent).toHaveLength(3);
  await t.save(5);
  expect(t.sent.at(-1)).toMatchObject({ text: "b", revision: 5 });
  await t.save(6);
  expect(t.saver.state.get()).toEqual({ kind: "saved" });
});

test("it tries at once when the connection is back", async () => {
  const t = setUp();
  t.write("a");
  await t.wait(SAVE_DELAY_MS);
  await t.fail();
  t.saver.retry();
  await t.wait(0);
  expect(t.sent).toHaveLength(2);
});

test("it keeps trying while the person is signed out", async () => {
  const t = setUp();
  t.write("a");
  await t.wait(SAVE_DELAY_MS);
  await t.answer({ result: "signed-out" });
  expect(t.saver.state.get()).toEqual({ kind: "signed-out" });
  t.saver.retry();
  await t.wait(0);
  await t.save(5);
  expect(t.saver.state.get()).toEqual({ kind: "saved" });
});

for (const result of ["outdated", "not-found"] as const) {
  test(`after the answer ${result} it never saves again`, async () => {
    const t = setUp();
    t.write("a");
    const flushed = t.saver.flush();
    await t.answer({ result });
    expect(await flushed).toBe(false);
    expect(t.saver.state.get()).toEqual({ kind: result });
    t.write("b");
    t.saver.leave();
    expect(await t.saver.flush()).toBe(false);
    await t.wait(60_000);
    expect(t.sent).toHaveLength(1);
    expect(t.saver.wouldLose).toBe(false);
  });
}

test("a draft that is refused is sent again after the next change", async () => {
  const t = setUp();
  t.write("a");
  const flushed = t.saver.flush();
  await t.answer({ result: "refused", message: "Too many steps" });
  expect(await flushed).toBe(false);
  expect(t.saver.state.get()).toEqual({
    kind: "refused",
    message: "Too many steps",
  });
  await t.wait(60_000);
  expect(t.sent).toHaveLength(1);
  t.write("b");
  await t.wait(SAVE_DELAY_MS);
  expect(t.sent.at(-1)).toMatchObject({ text: "b", revision: 4 });
});

test("closing the page saves at once, also behind a save on its way", async () => {
  const t = setUp();
  t.saver.leave();
  expect(t.sent).toEqual([]);
  t.write("a");
  expect(t.saver.wouldLose).toBe(false);
  t.saver.leave();
  expect(t.sent).toEqual([{ text: "a", revision: 4, keepalive: true }]);
  t.write("b");
  t.saver.leave();
  expect(t.sent.at(-1)).toEqual({ text: "b", revision: 5, keepalive: true });
});

test("a page that stays after all goes on from its last save", async () => {
  const t = setUp();
  t.write("a");
  t.saver.leave();
  t.write("b");
  t.saver.leave();
  t.write("c");
  await t.save(5);
  await t.save(6);
  await t.wait(SAVE_DELAY_MS);
  expect(t.sent.at(-1)).toEqual({ text: "c", revision: 6, keepalive: true });
  await t.save(7);
  expect(t.saver.state.get()).toEqual({ kind: "saved" });
  expect(t.saver.revision).toBe(7);
});

test("a draft too large to send after closing asks before the page closes", async () => {
  const t = setUp();
  t.write("€".repeat(20_000));
  expect(t.saver.wouldLose).toBe(true);
  t.saver.leave();
  expect(t.sent[0]?.keepalive).toBe(false);
});
