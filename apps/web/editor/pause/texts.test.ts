import type { ResumePlan } from "@z8x/adapters/postgres";
import { describe, expect, it } from "vitest";
import { cancelledText, heldText, movedText, pauseNotice } from "./texts";

const plan = (change: Partial<ResumePlan>): ResumePlan => ({
  seen: "",
  version: 2,
  held: 0,
  overdue: 0,
  needAnswer: 0,
  older: 0,
  groups: [],
  busy: 0,
  ...change,
});
const steps = (...names: string[]) =>
  names.map((name) => ({ name, isBegun: false }));

describe("the texts about held runs", () => {
  it.each([
    [{}, "No run is held."],
    [{ held: 1 }, "1 run was held while this workflow was paused."],
    [
      { held: 1, overdue: 1 },
      "1 run was held while this workflow was paused. It is due already, and would go on at once.",
    ],
    [
      { held: 1200, overdue: 3, needAnswer: 1 },
      "1,200 runs were held while this workflow was paused. 3 of them are due already, and would go on at once. 1 waits for an answer from you, also after you resume.",
    ],
  ])("counts them: %o", (change, text) => {
    expect(heldText(plan(change))).toBe(text);
  });

  it("names what they still do, and what your change does not reach", () => {
    const group = { runs: 2, canMove: true as const };
    expect(movedText({ ...group, toCome: steps("A"), tooLate: ["B"] })).toBe(
      "Still to do: “A”. These runs had already done “B”. Your change there does not reach them.",
    );
    expect(
      movedText({
        ...group,
        toCome: steps("A", "B", "C", "D", "E", "F"),
        tooLate: [],
      }),
    ).toBe("Still to do: “A”, “B”, “C”, “D” and 2 more.");
    expect(movedText({ ...group, toCome: [], tooLate: [] })).toBe(
      "Nothing is left to do.",
    );
  });

  it("says what came of cancelling", () => {
    expect(cancelledText({ stopped: 0, stopping: 0 })).toBe(
      "No run was waiting.",
    );
    expect(cancelledText({ stopped: 2, stopping: 1 })).toBe(
      "2 runs cancelled. 1 run stops after the step being worked on.",
    );
  });
});

describe("the notice about a stopped workflow", () => {
  const never = { pausedAt: null, pauseReason: null, planEnd: null };
  const pausedAt = new Date();

  it("says whether events are kept, and why nothing runs", () => {
    expect(pauseNotice(never)).toBeNull();
    const at = new Date("2026-12-20T18:30:00Z");
    const planEnd = { at, timeZone: "Asia/Kolkata" };
    expect(pauseNotice({ ...never, planEnd })).toMatchObject({
      // As the Plan page says it, on the clock of the workspace.
      title: "Your plan ended on 21 December 2026 at 00:00",
      text: expect.stringContaining("are kept for 30 days, up to 1,000"),
    });
    expect(
      pauseNotice({ pausedAt, pauseReason: "failures", planEnd: null })?.text,
    ).toContain("are kept for 30 days");
    // A person's pause wins over the plan, for events as well.
    expect(
      pauseNotice({ pausedAt, pauseReason: "person", planEnd })?.text,
    ).toContain("are not kept");
  });
});
