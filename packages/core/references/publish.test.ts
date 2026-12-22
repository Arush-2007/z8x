import { expect, test } from "vitest";
import { type WorkflowDraft, workflowDraft } from "../contracts";
import { type AnyNode, defineNode, nodeList, z } from "../node-format";
import { PublishError, prepareVersion } from "./publish";

const anything = z.record(z.string(), z.json());

function action(type: string, items: AnyNode["items"]) {
  return defineNode({
    type,
    version: 1,
    name: type,
    input: anything,
    output: anything,
    items,
    sideEffect: "none",
    run: () => ({ items: [] }),
  });
}

const nodes = nodeList({
  form: defineNode({
    type: "form",
    version: 1,
    name: "Form",
    input: anything,
    output: anything,
    start: { kind: "manual" },
  }),
  find: action("find", "many"),
  filter: action("filter", "one"),
  combine: action("combine", "merged"),
  send: action("send", "one"),
});

/** Steps are named after their ids. Lines are written as `form > find > send`. */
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
      return ids.slice(1).map((to, i) => ({ from: ids[i], to }));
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
