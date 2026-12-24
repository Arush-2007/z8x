import { expect, test } from "vitest";
import { type PublishedWorkflow, publishedWorkflow } from "../contracts";
import { checkMove, type StepTrace } from "./move";

type Steps = Record<string, { type?: string; version?: number; text?: string }>;

/** `form > apply > wait > follow`, unless a test says otherwise. */
const APPLICATION: Steps = { form: {}, apply: {}, wait: {}, follow: {} };
const IN_A_ROW = ["form > apply", "apply > wait", "wait > follow"];

/** The names of the steps are their ids in capitals. `"a:yes > b"` is a branch. */
const workflow = (
  steps: Steps = APPLICATION,
  lines: string[] = IN_A_ROW,
  usedBy: PublishedWorkflow["usedBy"] = {},
) =>
  publishedWorkflow.parse({
    inputs: [],
    steps: Object.entries(steps).map(([id, { text = "", ...node }]) => ({
      id,
      name: id.toUpperCase(),
      type: "any",
      version: 1,
      settings: { text },
      ...node,
    })),
    lines: lines.map((line) => {
      const [from = "", to = ""] = line.split(" > ");
      const [id, branch = null] = from.split(":");
      return { from: id, to, branch };
    }),
    usedBy,
  });

const trace = (
  stepId: string,
  state: StepTrace["state"] = "done",
  isWhole = true,
  hasWaysOut: boolean | null = state === "begun" ? null : false,
): StepTrace => ({ stepId, state, isWhole, hasWaysOut });

/** It has sent the application, and waits. */
const asleep = [trace("apply"), trace("wait", "begun")];
const move = (
  to: PublishedWorkflow,
  { steps = asleep, from = workflow(), start = "form" } = {},
) => checkMove({ startStepId: start, steps }, from, to);

const WAIT = { name: "WAIT", isBegun: true };
const FOLLOW = { name: "FOLLOW", isBegun: false };

test("a step that is still to come may change, and new ones may follow the wait", () => {
  expect(
    move(workflow({ ...APPLICATION, follow: { text: "corrected" } })),
  ).toEqual({ canMove: true, toCome: [WAIT, FOLLOW], tooLate: [] });

  const longer = workflow({ ...APPLICATION, extra: {} }, [
    "form > apply",
    "apply > wait",
    "wait > extra",
    "extra > follow",
  ]);
  expect(move(longer)).toEqual({
    canMove: true,
    toCome: [WAIT, { name: "EXTRA", isBegun: false }, FOLLOW],
    tooLate: [],
  });
});

test("a change in a step that is done comes too late, and says so", () => {
  const steps = { ...APPLICATION, apply: { text: "corrected" } };
  expect(move(workflow(steps))).toEqual({
    canMove: true,
    toCome: [WAIT, FOLLOW],
    tooLate: ["APPLY"],
  });
});

test.each<[string, PublishedWorkflow, string]>([
  [
    "the wait was deleted",
    workflow({ form: {}, apply: {}, follow: {} }, [
      "form > apply",
      "apply > follow",
    ]),
    "In the middle of “WAIT”, which no longer exists.",
  ],
  [
    "a step that is done was made again",
    workflow({ form: {}, again: {}, wait: {}, follow: {} }, [
      "form > again",
      "again > wait",
      "wait > follow",
    ]),
    "Already past “APPLY”, which no longer exists.",
  ],
  [
    "a step that is done became another kind",
    workflow({ ...APPLICATION, apply: { type: "other" } }),
    "Already past “APPLY”, which is another kind of step now.",
  ],
  [
    "the wait has a newer version of its node",
    workflow({ ...APPLICATION, wait: { version: 2 } }),
    "In the middle of “WAIT”, which is another kind of step now.",
  ],
  [
    "a new step stands before the wait",
    workflow({ ...APPLICATION, extra: {} }, [
      "form > apply",
      "apply > extra",
      "extra > wait",
      "wait > follow",
    ]),
    "In the middle of “WAIT”, and the lines that lead to it have changed.",
  ],
  [
    "the trigger was replaced",
    workflow({ hook: {}, apply: {}, wait: {}, follow: {} }, [
      "hook > apply",
      "apply > wait",
      "wait > follow",
    ]),
    "Started by “FORM”, which no longer exists.",
  ],
  [
    "the trigger no longer leads to what was done",
    workflow(APPLICATION, ["apply > wait", "wait > follow"]),
    "Already past “APPLY”, and the lines that lead to it have changed.",
  ],
])("a run stays when %s", (_what, to, reason) => {
  expect(move(to)).toEqual({ canMove: false, reason });
});

test("a run that has not begun needs only its trigger", () => {
  const to = workflow({ form: { text: "new" }, other: {} }, ["form > other"]);
  expect(move(to, { steps: [] })).toEqual({
    canMove: true,
    toCome: [{ name: "OTHER", isBegun: false }],
    tooLate: [],
  });
  const replaced = workflow({ form: { type: "other" } }, []);
  expect(move(replaced, { steps: [] })).toEqual({
    canMove: false,
    reason: "Started by “FORM”, which is another kind of step now.",
  });
});

test("another trigger may be joined to a step that is done", () => {
  const to = workflow({ ...APPLICATION, timer: {} }, [
    "timer > apply",
    ...IN_A_ROW,
  ]);
  expect(move(to)).toMatchObject({ canMove: true });
});

test("a step to come may only use what was saved in full", () => {
  const to = (user: string) =>
    workflow(APPLICATION, IN_A_ROW, { apply: [user] });
  const sample = [trace("apply", "done", false), trace("wait", "begun")];
  const refused = (name: string) => ({
    canMove: false,
    reason: `“${name}” now uses what “APPLY” gave, and only a part of that was saved.`,
  });
  expect(move(to("follow"), { steps: sample })).toEqual(refused("FOLLOW"));
  // The step that goes on in the middle needs it as well.
  expect(move(to("wait"), { steps: sample })).toEqual(refused("WAIT"));
  expect(move(to("follow"))).toMatchObject({ canMove: true });
  // Nobody needs it any more, or never did.
  const passed = [trace("apply", "done", false), trace("wait")];
  expect(move(to("wait"), { steps: passed })).toMatchObject({ canMove: true });
  expect(move(workflow(), { steps: sample })).toMatchObject({ canMove: true });
});

test("a step that is done must still have the ways out by which its items left", () => {
  // `apply` is done, and the run waits on another path.
  const version = (line: string) =>
    workflow(APPLICATION, ["form > apply", "form > wait", line]);
  const plain = version("apply > follow");
  const divided = version("apply:answered > follow");
  const done = (hasWaysOut: boolean) => [
    trace("apply", "done", true, hasWaysOut),
    trace("wait", "begun"),
  ];
  const refused = {
    canMove: false,
    reason: "Already past “APPLY”, which has other ways out now.",
  };
  expect(move(divided, { from: plain, steps: done(false) })).toEqual(refused);
  expect(move(plain, { from: divided, steps: done(true) })).toEqual(refused);
  // Also when no line left it before.
  const ended = workflow(APPLICATION, ["form > apply", "form > wait"]);
  expect(move(divided, { from: ended, steps: done(false) })).toEqual(refused);

  for (const [same, hasWaysOut] of [
    [plain, false],
    [divided, true],
  ] as const) {
    expect(move(same, { from: same, steps: done(hasWaysOut) })).toMatchObject({
      canMove: true,
    });
  }
  // Another way out of the same step may get its first line.
  expect(
    move(version("apply:failed > follow"), {
      from: divided,
      steps: done(true),
    }),
  ).toMatchObject({ canMove: true });
  // It has not been done yet, so it takes the new ways out.
  expect(
    move(divided, { from: plain, steps: [trace("wait", "begun")] }),
  ).toMatchObject({ canMove: true });
});

test("the order of the lines counts only in the middle of a list", () => {
  const steps = { form: {}, a: {}, b: {}, join: {} };
  const lines = ["form > a", "form > b"];
  const from = workflow(steps, [...lines, "a > join", "b > join"]);
  const to = workflow(steps, [...lines, "b > join", "a > join"]);
  const done = [trace("a"), trace("b")];
  expect(
    move(to, { from, steps: [...done, trace("join", "begun")] }),
  ).toMatchObject({ canMove: false });
  expect(move(to, { from, steps: [...done, trace("join")] })).toMatchObject({
    canMove: true,
  });
});

test("a skipped step may be deleted, but gets no new items", () => {
  const steps = { form: {}, check: {}, no: {}, yes: {} };
  const from = workflow(steps, [
    "form > check",
    "check:n > no",
    "check:y > yes",
  ]);
  const skipped = [trace("check"), trace("no", "skipped")];
  const without = workflow({ form: {}, check: {}, yes: {} }, [
    "form > check",
    "check:y > yes",
  ]);
  expect(move(without, { from, steps: skipped })).toMatchObject({
    canMove: true,
  });
  const turned = workflow(steps, [
    "form > check",
    "check:y > no",
    "check:n > yes",
  ]);
  expect(move(turned, { from, steps: skipped })).toEqual({
    canMove: false,
    reason: "Already past “NO”, and the lines that lead to it have changed.",
  });
});

/** `form > read > split > apply > wait > follow`, and `form > beside`. */
const SPLIT: Steps = {
  form: {},
  read: {},
  split: {},
  apply: {},
  wait: {},
  follow: { text: "uses read" },
  beside: {},
};
const SPLIT_LINES = [
  "form > read",
  "read > split",
  "split > apply",
  "apply > wait",
  "wait > follow",
  "form > beside",
];
const movePart = (
  steps: Steps,
  lines = SPLIT_LINES,
  usedBy: PublishedWorkflow["usedBy"] = {},
  readIsWhole = true,
) =>
  checkMove(
    {
      startStepId: "split",
      steps: asleep,
      earlier: {
        startStepId: "form",
        steps: [
          trace("read", "done", readIsWhole),
          trace("split", "done", false),
          trace("beside"),
        ],
      },
    },
    workflow(SPLIT, SPLIT_LINES),
    workflow(steps, lines, usedBy),
  );

test("a run of a split also needs what lies behind the split to stay", () => {
  expect(movePart({ ...SPLIT, read: { text: "other" } })).toEqual({
    canMove: true,
    toCome: [WAIT, FOLLOW],
    tooLate: ["READ"],
  });

  const { read: _, ...withoutRead } = SPLIT;
  expect(
    movePart(withoutRead, [
      "form > split",
      "split > apply",
      "apply > wait",
      "wait > follow",
    ]),
  ).toEqual({
    canMove: false,
    reason: "Already past “READ”, which no longer exists.",
  });
  expect(movePart({ ...SPLIT, form: { type: "other" } })).toEqual({
    canMove: false,
    reason: "Started by “FORM”, which is another kind of step now.",
  });
  expect(movePart(SPLIT, [...SPLIT_LINES, "form > split"])).toEqual({
    canMove: false,
    reason: "Already past “SPLIT”, and the lines that lead to it have changed.",
  });
  expect(movePart(SPLIT, SPLIT_LINES, { read: ["follow"] }, false)).toEqual({
    canMove: false,
    reason:
      "“FOLLOW” now uses what “READ” gave, and only a part of that was saved.",
  });
  // It holds its own item of the split.
  expect(movePart(SPLIT, SPLIT_LINES, { split: ["follow"] })).toMatchObject({
    canMove: true,
  });
});

test("a run of a split counts the ways out of the steps before the split", () => {
  const run = {
    startStepId: "split",
    steps: asleep,
    earlier: {
      startStepId: "form",
      steps: [trace("read"), trace("split", "done", false)],
    },
  };
  const from = workflow(SPLIT, [...SPLIT_LINES, "read > follow"]);
  const divided = workflow(SPLIT, [...SPLIT_LINES, "read:answered > follow"]);
  expect(checkMove(run, from, divided)).toEqual({
    canMove: false,
    reason: "Already past “READ”, which has other ways out now.",
  });
  expect(checkMove(run, from, from)).toMatchObject({ canMove: true });
});

test("another path of the run that was split does not matter to its runs", () => {
  const { beside: _, ...without } = SPLIT;
  expect(movePart(without, SPLIT_LINES.slice(0, -1))).toMatchObject({
    canMove: true,
  });
});
