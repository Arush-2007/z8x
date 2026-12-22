import type { WorkflowDraft } from "@z8x/core/contracts";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { fingerprint } from "./fingerprint";
import {
  SAVE_DELAY_MS,
  type SaveAnswer,
  type SaveRequest,
  Saver,
  wouldLose,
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
  const sent: SaveRequest[] = [];
  const onItsWay = { bytes: 0 };
  const answers: {
    give: (answer: SaveAnswer<string>) => void;
    fail: () => void;
  }[] = [];
  const saved: string[] = [];
  const saver = new Saver<string>({
    revision: 4,
    draft: () => draft,
    onItsWay,
    send: (request) => {
      sent.push(request);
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
    /** Text, revision, and `+` if it goes on after the page has closed. */
    get requests() {
      return sent.map(({ draft: { inputs }, revision, keepalive }) =>
        [inputs[0]?.value, revision, ...(keepalive ? ["+"] : [])].join(" "),
      );
    },
    wouldLose: () => wouldLose([saver], onItsWay),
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
  expect(t.requests).toEqual(["ab 4"]);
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
  expect(t.requests).toEqual(["a 4", "c 5"]);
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
  expect(t.wouldLose()).toBe(true);
  t.write("b");
  expect(t.saver.state.get()).toEqual({ kind: "retrying" });
  await t.wait(SAVE_DELAY_MS);
  // A change does not wait for the next try.
  expect(t.requests).toEqual(["a 4", "a 4"]);
  await t.fail();
  await t.wait(3_999);
  expect(t.sent).toHaveLength(2);
  await t.wait(1);
  expect(t.sent).toHaveLength(3);
  await t.save(5);
  expect(t.requests.at(-1)).toBe("b 5");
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
    expect(t.wouldLose()).toBe(false);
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
  expect(t.requests.at(-1)).toBe("b 4");
});

/** Saves as the route does, over what this tab sent or over its revision. */
function serve(
  server: { draft: WorkflowDraft; revision: number },
  { draft, revision, unanswered }: SaveRequest,
): SaveAnswer<string> {
  const isSame = fingerprint(server.draft) === fingerprint(draft);
  if (isSame) return { result: "saved", revision: server.revision, saved: "" };
  const isOwn = unanswered.includes(fingerprint(server.draft));
  if (revision !== server.revision && !isOwn) return { result: "outdated" };
  server.draft = draft;
  server.revision++;
  return { result: "saved", revision: server.revision, saved: "" };
}

describe("closing the page", () => {
  /** One save is on its way, and the page closes after one more change. */
  function close() {
    const t = setUp();
    t.write("a");
    t.saver.flush();
    t.write("b");
    expect(t.wouldLose()).toBe(false);
    t.saver.leave();
    expect(t.requests).toEqual(["a 4", "b 4 +"]);
    const [first, second] = t.sent as [SaveRequest, SaveRequest];
    return { t, first, second };
  }

  test("sends the newest draft once, and nothing when all is saved", () => {
    const t = setUp();
    t.saver.leave();
    expect(t.requests).toEqual([]);
    t.write("a");
    t.saver.leave();
    t.saver.leave();
    expect(t.requests).toEqual(["a 4 +"]);
  });

  test("the newest draft wins in whatever order the two arrive", () => {
    const { first, second } = close();
    for (const order of [
      [first, second],
      [second, first],
    ]) {
      const server = { draft: draftOf(""), revision: 4 };
      for (const request of order) serve(server, request);
      expect(server.draft).toEqual(draftOf("b"));
    }
  });

  test("it never replaces what another tab saved first", () => {
    const { first, second } = close();
    const server = { draft: draftOf("other tab"), revision: 5 };
    expect(serve(server, first)).toEqual({ result: "outdated" });
    expect(serve(server, second)).toEqual({ result: "outdated" });
    expect(server.draft).toEqual(draftOf("other tab"));
  });

  test("a page that stays goes on from its last save", async () => {
    const { t } = close();
    t.write("c");
    await t.save(5);
    await t.wait(SAVE_DELAY_MS);
    // It waits for the one that it sent when it seemed to close.
    expect(t.sent).toHaveLength(2);
    await t.save(6);
    expect(t.requests.at(-1)).toBe("c 6");
    await t.save(7);
    expect(t.saver.state.get()).toEqual({ kind: "saved" });
    expect(t.saver.revision).toBe(7);
  });

  test("a page that stays is not outdated by its own save", async () => {
    const { t } = close();
    // The second one came first, so the first one is refused.
    await t.answer({ result: "outdated" });
    expect(t.saver.state.get()).toEqual({ kind: "saving" });
    await t.save(5);
    expect(t.saver.state.get()).toEqual({ kind: "saved" });
    t.write("c");
    t.saver.flush();
    expect(t.requests.at(-1)).toBe("c 5");
    expect(t.sent.at(-1)?.unanswered).toEqual([]);
  });

  test("a page that stays finds its own save when the answer was lost", async () => {
    const { t, first, second } = close();
    const server = { draft: draftOf(""), revision: 4 };
    serve(server, second);
    await t.answer(serve(server, first));
    await t.fail();
    expect(t.requests.at(-1)).toBe("b 4");
    await t.answer(serve(server, t.sent[2] as SaveRequest));
    expect(t.saver.state.get()).toEqual({ kind: "saved" });
  });

  test("a page that stays learns that another tab was first", async () => {
    const { t } = close();
    await t.answer({ result: "outdated" });
    await t.answer({ result: "outdated" });
    await t.answer({ result: "outdated" });
    expect(t.saver.state.get()).toEqual({ kind: "outdated" });
    expect(t.sent).toHaveLength(3);
  });

  test("a large draft fits beside a save on its way", () => {
    const t = setUp();
    t.write("a".repeat(50_000));
    t.saver.flush();
    t.write("b".repeat(50_000));
    expect(t.wouldLose()).toBe(false);
    t.saver.leave();
    expect(t.sent.map(({ keepalive }) => keepalive)).toEqual([false, true]);
    // A second one of this size does not.
    t.write("c".repeat(50_000));
    expect(t.wouldLose()).toBe(true);
  });

  test("a draft that is too large asks first", () => {
    const t = setUp();
    t.write("€".repeat(20_000));
    expect(t.wouldLose()).toBe(true);
    t.saver.leave();
    expect(t.sent[0]?.keepalive).toBe(false);
  });

  test("two workflows of one page count together", () => {
    const savers = [setUp(), setUp()].map((t) => {
      t.write("a".repeat(35_000));
      return t.saver;
    });
    expect(savers.map((saver) => wouldLose([saver]))).toEqual([false, false]);
    expect(wouldLose(savers)).toBe(true);
  });
});
