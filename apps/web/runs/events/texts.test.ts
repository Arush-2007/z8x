import { expect, it } from "vitest";
import { eventsNotice } from "./texts";

const notice = (change: Partial<Parameters<typeof eventsNotice>[0]>) =>
  eventsNotice({ count: 5, lost: 0, isFull: false, stopped: null, ...change });

it.each([
  [
    {},
    "They do not run by themselves. Each one counts as a run of this month.",
  ],
  [
    { count: 1 },
    "It does not run by itself. It counts as a run of this month.",
  ],
  [
    { stopped: "failures" as const },
    "You can run them when the workflow goes on again.",
  ],
  [
    { lost: 5 },
    "They can only be discarded, because the step that they would start no longer exists.",
  ],
])("says what can be done with kept events: %o", (change, text) => {
  expect(notice(change).text).toBe(text);
});

it("says when some can only be discarded, and when later ones can be lost", () => {
  expect(notice({ count: 1 }).title).toBe(
    "1 event arrived while this workflow was stopped",
  );
  expect(notice({ count: 1_000, lost: 1, isFull: true }).text).toBe(
    "They do not run by themselves. Each one counts as a run of this month. 1 can only be discarded, because the step that it would start no longer exists. No more than 1,000 are kept, so later ones can be lost until you run or discard some. A Google Form tries again for 7 days.",
  );
});
