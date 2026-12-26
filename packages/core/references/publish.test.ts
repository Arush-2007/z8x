import { expect, test } from "vitest";
import {
  type JsonObject,
  type WorkflowDraft,
  workflowDraft,
} from "../contracts";
import { type AnyNode, defineNode, nodeList, z } from "../node-format";
import { checkDraft, PublishError, prepareVersion } from "./publish";

/** What only a screen needs. */
const picture = { description: "Only for tests", icon: "circle" };

const anything = z.record(z.string(), z.json());

function action(
  type: string,
  items: AnyNode["items"],
  more: Pick<AnyNode, "neverFilled"> & {
    branches?: string[] | ((settings: JsonObject) => string[]);
    splits?: true;
    branchNames?: (settings: JsonObject) => Record<string, string>;
  } = {},
) {
  return defineNode({
    type,
    version: 1,
    name: type,
    ...picture,
    input: anything,
    output: anything,
    items,
    sideEffect: "none",
    run: () => ({ items: [] }),
    ...more,
  });
}

const nodes = nodeList({
  form: defineNode({
    type: "form",
    version: 1,
    name: "Form",
    ...picture,
    input: anything,
    output: anything,
    start: { kind: "manual" },
  }),
  find: action("find", "many"),
  filter: action("filter", "one"),
  combine: action("combine", "merged"),
  send: action("send", "one"),
  condition: action("condition", "one", { branches: ["true", "false"] }),
  switch: action("switch", "one", {
    branches: (settings) => Object.keys(settings.cases ?? {}),
    branchNames: () => ({ paid: "Paid in full" }),
  }),
  split: action("split", "one", { splits: true }),
  calculate: action("calculate", "one", { neverFilled: ["formula"] }),
});

/**
 * Steps are named after their ids. Lines are written as `form > find > send`, or
 * as `check:true > send` for a line that leaves by a branch.
 */
function draft(
  steps: Record<string, [type: string, text?: string]>,
  ...paths: string[]
): WorkflowDraft {
  return workflowDraft.parse({
    inputs: [{ name: "city", label: "City", kind: "text", value: "Pune" }],
    steps: Object.entries(steps).map(([id, [type, text = ""]]) => ({
      id,
      name: id,
      type,
      version: 1,
      settings: { nested: [{ text }] },
    })),
    lines: paths.flatMap((path) => {
      const ids = path.split(" > ");
      return ids.slice(1).map((next, i) => {
        const [from, branch] = (ids[i] ?? "").split(":");
        return { from, branch, to: next.split(":")[0] };
      });
    }),
  });
}

function problems(workflow: WorkflowDraft): string[] {
  try {
    prepareVersion(workflow, nodes);
    return [];
  } catch (error) {
    if (error instanceof PublishError) return error.problems;
    throw error;
  }
}

test("lists which later steps use each step", () => {
  const version = prepareVersion(
    draft(
      {
        form: ["form"],
        find: ["find", "@<form.phone>@ @<inputs.city>@"],
        filter: ["filter", "@<find.paid>@"],
        send: ["send", "@<find.name>@ @<find.due>@"],
      },
      "form > find > filter > send",
    ),
    nodes,
  );
  expect(version.usedBy).toEqual({ form: ["find"], find: ["filter", "send"] });
});

test("refuses a row from before items were combined", () => {
  const workflow = draft(
    {
      form: ["form"],
      find: ["find"],
      combine: ["combine", "@<find.name>@"],
      send: ["send", "@<find.name>@ @<combine.text>@"],
    },
    "form > find > combine > send",
  );
  expect(problems(workflow)).toEqual([
    "“send” uses “find”, but “combine” makes one item out of many in between, so there is no single item to use. Use “combine” instead.",
  ]);
});

test("allows a step that gives one item, even after items were combined", () => {
  const workflow = draft(
    {
      form: ["form"],
      check: ["filter"],
      find: ["find"],
      combine: ["combine"],
      send: ["send", "@<form.city>@ @<check.ok>@"],
    },
    "form > check > find > combine > send",
  );
  expect(problems(workflow)).toEqual([]);
});

test("two triggers may lead to a step that is used after combining", () => {
  const workflow = draft(
    {
      form: ["form"],
      form2: ["form"],
      check: ["filter"],
      combine: ["combine"],
      send: ["send", "@<check.ok>@"],
    },
    "form > check > combine > send",
    "form2 > check",
  );
  expect(problems(workflow)).toEqual([]);
});

test("refuses a step that may not have run", () => {
  const steps: Record<string, [string, string?]> = {
    form: ["form"],
    left: ["filter"],
    right: ["filter"],
    send: ["send", "@<left.ok>@"],
  };
  expect(
    problems(draft(steps, "form > left > send", "form > right > send")),
  ).toEqual([
    "“send” uses “left”, but it can also be reached without it, so there may be no value to use.",
  ]);
  expect(problems(draft(steps, "form > left", "form > right > send"))).toEqual([
    "“send” uses “left”, which does not run before it.",
  ]);
});

test("refuses steps, inputs and nodes that do not exist", () => {
  const workflow = draft(
    {
      form: ["form"],
      send: ["send", "@<gone.name>@ @<inputs.town>@"],
      odd: ["missing"],
    },
    "form > send > odd",
  );
  expect(problems(workflow)).toEqual([
    "“send” uses a step that no longer exists (gone).",
    "“send” uses the workflow input “town”, which does not exist.",
    "“odd” uses the node “missing” version 1, which does not exist.",
  ]);
});

test("refuses a reference inside a formula, and allows one beside it", () => {
  const workflow = (settings: WorkflowDraft["steps"][number]["settings"]) => {
    const result = draft(
      { form: ["form"], double: ["calculate"] },
      "form > double",
    );
    for (const step of result.steps) {
      if (step.id === "double") step.settings = settings;
    }
    return result;
  };

  expect(problems(workflow({ formula: "2 * @<form.price>@" }))).toEqual([
    "“double” has a reference inside its setting “formula”, which is never filled in. Put the reference in a setting of its own, and use that one there.",
  ]);
  expect(
    problems(workflow({ formula: "2 * price", price: "@<form.price>@" })),
  ).toEqual([]);
});

test("refuses loops, and says once which steps are in each", () => {
  const steps: Record<string, [string]> = {
    form: ["form"],
    a: ["filter"],
    b: ["filter"],
    c: ["filter"],
    d: ["filter"],
  };
  expect(problems(draft(steps, "form > a > b > c > a", "c > d"))).toEqual([
    "“a”, “b”, “c” make a loop, so they would never end.",
  ]);
  expect(problems(draft(steps, "form > a > a", "b > c > b"))).toEqual([
    "“a” is joined to itself, so it would never end.",
    "“b”, “c” make a loop, so they would never end.",
  ]);
  expect(
    problems(draft(steps, "form > a > b > d", "a > c > d")),
    "two ways that join again are not a loop",
  ).toEqual([]);
});

test("refuses a line into a trigger", () => {
  const workflow = draft(
    { form: ["form"], send: ["send"], form2: ["form"] },
    "form > send > form2",
  );
  expect(problems(workflow)).toEqual([
    "“form2” starts the workflow, so no line can lead into it.",
  ]);
});

test("refuses a line that leaves by a branch the node does not have", () => {
  const steps: Record<string, [string]> = {
    form: ["form"],
    check: ["condition"],
    sort: ["switch"],
    send: ["send"],
  };
  const withCases = (...lines: string[]) => {
    const result = draft(steps, ...lines);
    for (const step of result.steps) {
      if (step.id === "sort") step.settings = { cases: { paid: 1, due: 2 } };
    }
    return problems(result);
  };

  expect(
    withCases("form > check:true > send", "check:false > sort:due > send"),
  ).toEqual([]);
  expect(
    withCases("form > check:maybe > send", "check > sort:late > send"),
  ).toEqual([
    "The line from “check” to “send” leaves by the branch “maybe”, which does not exist.",
    "The line from “check” to “sort” must say which branch it leaves by.",
    "The line from “sort” to “send” leaves by the branch “late”, which does not exist.",
  ]);
  expect(withCases("form:true > send")).toEqual([
    "The line from “form” to “send” leaves by the branch “true”, which does not exist.",
  ]);
});

test("a draft without a layout is still a draft, and one with it can be published", () => {
  const workflow = draft({ form: ["form"] });
  expect(workflow).not.toHaveProperty("layout");
  const placed = workflowDraft.parse({
    ...workflow,
    layout: { form: { x: -12.5, y: 40 }, gone: { x: 0, y: 0 } },
  });
  expect(prepareVersion(placed, nodes).layout).toEqual(placed.layout);
  expect(
    workflowDraft.safeParse({ ...workflow, layout: { form: { x: "1" } } })
      .success,
  ).toBe(false);
});

test("runs cannot be named after a step that is gone", () => {
  const workflow = draft({ form: ["form"], send: ["send"] }, "form > send");
  const named = (stepId: string) =>
    workflowDraft.parse({ ...workflow, runName: { stepId, path: "order.no" } });
  expect(prepareVersion(named("send"), nodes).runName).toEqual({
    stepId: "send",
    path: "order.no",
  });
  expect(prepareVersion(named("send"), nodes).usedBy).toEqual({});
  // Still a draft, because a step can be deleted before another value is chosen.
  const gone = named("gone");
  expect(checkDraft(gone, nodes).problems).toMatchObject([
    { stepId: null, message: expect.stringContaining("no longer exists") },
  ]);
  expect(() => prepareVersion(gone, nodes)).toThrow("no longer exists");
});

test("each problem says where it is, and what kind it is", () => {
  const workflow = draft(
    {
      form: ["form"],
      a: ["send", "@<gone.x>@ and @<gone.x>@"],
      b: ["send"],
      form2: ["form"],
      alone: ["send"],
      after: ["send"],
    },
    "form > a > form2",
    "form:maybe > b",
    "alone > after",
  );
  const at = (stepId: string, setting: string | null, kind: string) =>
    expect.objectContaining({ stepId, setting, kind });
  expect(checkDraft(workflow, nodes).problems).toEqual([
    at("form2", null, "line"),
    at("form", null, "line"),
    at("a", "nested.0.text", "reference"),
    {
      stepId: "alone",
      setting: null,
      kind: "never-runs",
      message: "“alone” never runs, because no trigger leads to it.",
    },
    at("after", null, "never-runs"),
  ]);
});

test("a step that never runs is only a warning", () => {
  const workflow = draft({ form: ["form"], alone: ["send"] });
  expect(checkDraft(workflow, nodes).problems).toHaveLength(1);
  expect(problems(workflow)).toEqual([]);
});

test("refuses two steps with one name, and a name that references cannot hold", () => {
  const workflow = draft(
    { form: ["form"], a: ["send"], b: ["send"] },
    "form > a > b",
  );
  const [, a, b] = workflow.steps;
  if (!a || !b) throw new Error("There are three steps");
  b.name = "a";
  expect(problems(workflow)).toEqual([
    "Two steps have the name “a”. Give each its own name.",
  ]);
  b.name = "Unpaid bills";
  expect(problems(workflow)).toEqual([
    "“Unpaid bills” cannot be the name of a step. Use only letters, digits and _.",
  ]);
});

test("gives the branches of each step with their names", () => {
  const workflow = draft({
    form: ["form"],
    check: ["condition"],
    sort: ["switch"],
    odd: ["missing"],
  });
  for (const step of workflow.steps) {
    if (step.id === "sort") step.settings = { cases: { paid: 1, due: 2 } };
  }
  expect(checkDraft(workflow, nodes).branches).toEqual({
    form: [],
    check: [
      { id: "true", name: "true" },
      { id: "false", name: "false" },
    ],
    sort: [
      { id: "paid", name: "Paid in full" },
      { id: "due", name: "due" },
    ],
    odd: [],
  });
});

test("refuses a line that leads around a split", () => {
  const steps = {
    form: ["form"],
    find: ["find"],
    split: ["split"],
    send: ["send"],
    again: ["split"],
    last: ["send"],
  } as Record<string, [string]>;
  const inARow = "form > find > split > send > again > last";
  expect(problems(draft(steps, inARow))).toEqual([]);

  const wrong = (step: string, split: string, from: string) =>
    `“${step}” comes after “${split}”, which goes on in a run of its own for each item. So nothing can arrive there from “${from}”. Remove that line, or put “${from}” before “${split}”.`;
  expect(problems(draft(steps, inARow, "find > send"))).toEqual([
    wrong("send", "split", "find"),
  ]);
  expect(problems(draft(steps, inARow, "send > last"))).toEqual([
    wrong("last", "again", "send"),
  ]);
  // Two splits beside each other cannot meet either.
  expect(
    problems(
      draft(steps, "form > split > send > last", "form > find > again > last"),
    ),
  ).toEqual([wrong("last", "split", "again"), wrong("last", "again", "send")]);
});

test("another trigger may lead to a step after a split", () => {
  const steps = {
    form: ["form"],
    split: ["split"],
    other: ["form"],
    send: ["send"],
  } as Record<string, [string]>;
  expect(problems(draft(steps, "form > split > send", "other > send"))).toEqual(
    [],
  );
});
