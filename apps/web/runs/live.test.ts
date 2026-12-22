import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { liveResponse } from "./live";
import { type LiveRun, LiveRuns } from "./live-runs";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const place = { workspaceId: "a", runId: "1" };

/** A run that is read in 100 ms. */
function setUp() {
  const run: LiveRun = {
    runId: "1",
    versionId: "",
    isOver: false,
    glance: "",
    json: '"here"',
  };
  let glances = 0;
  const runs = new LiveRuns({
    listen() {},
    read: () => new Promise((resolve) => setTimeout(() => resolve(run), 100)),
    async glance(places) {
      glances += places.length;
      return places.map(() => "");
    },
  });
  const visitor = new AbortController();
  return {
    open: () => liveResponse(place, visitor.signal, runs),
    leave: () => visitor.abort(),
    /** Neither a timer nor a look at the run may stay behind. */
    async expectNothingLeft() {
      await vi.advanceTimersByTimeAsync(2_000);
      const before = glances;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(glances).toBe(before);
      expect(vi.getTimerCount()).toBe(0);
    },
  };
}

test("a visitor who left before the stream began leaves nothing behind", async () => {
  const t = setUp();
  t.leave();
  await t.open();
  await t.expectNothingLeft();
});

test("a visitor who leaves during the first read leaves nothing behind", async () => {
  const t = setUp();
  const answer = t.open();
  await vi.advanceTimersByTimeAsync(50);
  t.leave();
  await answer;
  await t.expectNothingLeft();
});

test("a visitor who leaves later leaves nothing behind", async () => {
  const t = setUp();
  const answer = t.open();
  await vi.advanceTimersByTimeAsync(200);
  const reader = (await answer).body?.getReader();
  const text = new TextDecoder();
  expect(text.decode((await reader?.read())?.value)).toBe("retry: 2000\n\n");
  expect(text.decode((await reader?.read())?.value)).toBe('data: "here"\n\n');
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  t.leave();
  await t.expectNothingLeft();
});

test("a stream that nobody reads any more leaves nothing behind", async () => {
  const t = setUp();
  const answer = t.open();
  await vi.advanceTimersByTimeAsync(200);
  await (await answer).body?.cancel();
  await t.expectNothingLeft();
  // The browser's connection often ends after its stream.
  t.leave();
});
