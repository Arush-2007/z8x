import { type WorkflowDraft, workflowDraft } from "@z8x/core/contracts";
import { describe, expect, it } from "vitest";
import {
  fromDraft,
  isSameCanvas,
  isSameWork,
  type StepNode,
  toDraft,
} from "./draft";

const step = (id: string, over: object = {}) => ({
  id,
  name: id.toUpperCase(),
  type: "switch",
  version: 2,
  connectionId: "c1",
  settings: { cases: [{ id: "x" }] },
  ...over,
});

const draft: WorkflowDraft = {
  inputs: [{ name: "due", label: "Due", kind: "date", value: null }],
  steps: [step("b"), step("a"), step("c")],
  lines: [
    { from: "a", to: "b", branch: "x" },
    { from: "b", to: "c", branch: null },
    { from: "a", to: "c", branch: "y" },
  ],
  layout: { b: { x: 10, y: 20 }, a: { x: -5.5, y: 0 }, c: { x: 0, y: 0 } },
};

const roundTrip = (from: WorkflowDraft) => {
  const { nodes, edges } = fromDraft(from);
  return toDraft(nodes, edges, from);
};

describe("toDraft and fromDraft", () => {
  it("give back the same draft, in the same order", () => {
    expect(JSON.stringify(roundTrip(draft))).toBe(JSON.stringify(draft));
    expect(workflowDraft.parse(roundTrip(draft))).toEqual(draft);
  });

  it("keep how far a list is stretched, and notice when that changes", () => {
    const stretch = (x: number): WorkflowDraft => ({
      ...draft,
      layout: { ...draft.layout, a: { x: 0, y: 0, rows: { x, y: 300 } } },
    });
    expect(workflowDraft.parse(roundTrip(stretch(113)))).toEqual(stretch(113));

    const shown = fromDraft(stretch(113));
    expect(fromDraft(stretch(113), shown).nodes[1]).toBe(shown.nodes[1]);
    const other = fromDraft(stretch(120), shown);
    expect(other.nodes[1]?.data.rows).toEqual({ x: 120, y: 300 });
    expect(isSameCanvas(shown, other)).toBe(false);
    expect(isSameWork(stretch(113), draft)).toBe(true);
  });

  it("drop a line that is drawn twice", () => {
    const [first] = draft.lines;
    if (!first) throw new Error();
    const twice = { ...draft, lines: [...draft.lines, { ...first }] };
    expect(roundTrip(twice)).toEqual(draft);
  });

  it("know nothing about what else React Flow keeps", () => {
    const { nodes, edges } = fromDraft(draft);
    const used = nodes.map((node) => ({
      ...node,
      selected: true,
      dragging: false,
      measured: { width: 80, height: 80 },
    }));
    const drawn = edges.map((edge) => ({ ...edge, id: "?", selected: true }));
    expect(toDraft(used, drawn, draft)).toEqual(draft);
  });

  it("keep the objects that did not change", () => {
    const shown = fromDraft(draft);
    const moved = fromDraft(
      { ...draft, layout: { ...draft.layout, c: { x: 50, y: 0 } } },
      shown,
    );
    expect(moved.nodes[0]).toBe(shown.nodes[0]);
    expect(moved.nodes[1]).toBe(shown.nodes[1]);
    expect(moved.nodes[2]).toMatchObject({ position: { x: 50, y: 0 } });
    expect(moved.nodes[2]?.data).toEqual(shown.nodes[2]?.data);
    expect(moved.edges).toEqual(shown.edges);
    expect(moved.edges[0]).toBe(shown.edges[0]);

    const renamed = fromDraft(
      {
        ...draft,
        steps: draft.steps.map((each) =>
          each.id === "a" ? { ...each, name: "Z" } : each,
        ),
      },
      shown,
    );
    expect(renamed.nodes[0]).toBe(shown.nodes[0]);
    expect(renamed.nodes[1]?.data.name).toBe("Z");
  });
});

it("moving a step is no change to publish, anything else is", () => {
  expect(isSameWork(draft, { ...draft, layout: {} })).toBe(true);
  expect(isSameWork(draft, { ...draft, lines: [] })).toBe(false);
  const runName = { stepId: "a", path: "text" };
  expect(isSameWork(draft, { ...draft, runName })).toBe(false);
});

describe("isSameCanvas", () => {
  const canvas = fromDraft(draft);
  const [first, ...others] = canvas.nodes as [StepNode, ...StepNode[]];

  it("selecting or measuring a step changes nothing", () => {
    const nodes = [{ ...first, selected: true, measured: {} }, ...others];
    expect(isSameCanvas(canvas, { ...canvas, nodes })).toBe(true);
  });

  it.each([
    ["a new place", [{ ...first, position: { x: -9, y: 0 } }, ...others]],
    ["new settings", [{ ...first, data: { ...first.data } }, ...others]],
    ["one step less", others],
  ])("notices %s", (_, nodes) => {
    expect(isSameCanvas(canvas, { ...canvas, nodes })).toBe(false);
  });

  it("notices one line less", () => {
    const edges = canvas.edges.slice(1);
    expect(isSameCanvas(canvas, { ...canvas, edges })).toBe(false);
  });
});
