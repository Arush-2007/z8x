import { describe, expect, it } from "vitest";
import { copiedLines, duplicateSelectedNodes } from "./copy-steps";
import { lineOf, type StepNode } from "./draft";
import { selectAllNodes, shouldSuppressShortcut } from "./node-shortcuts";

const node = (
  id: string,
  { name = id, ...over }: Partial<StepNode> & { name?: string } = {},
): StepNode => ({
  id,
  type: "step",
  position: { x: 100, y: 200 },
  data: {
    name,
    type: "http-request",
    version: 1,
    connectionId: null,
    settings: { url: "https://a.b" },
  },
  ...over,
});

const duplicate = (
  nodes: StepNode[],
  options: Partial<Parameters<typeof duplicateSelectedNodes>[1]> = {},
) => {
  let made = 0;
  return duplicateSelectedNodes(nodes, {
    makeId: () => `copy-${++made}`,
    usedNames: nodes.map(({ data }) => data.name),
    ...options,
  });
};

describe("duplicateSelectedNodes", () => {
  it("returns the same list when nothing is selected", () => {
    const nodes = [node("a", { selected: false }), node("b")];
    expect(duplicate(nodes)).toBe(nodes);
  });

  it("adds a selected copy beside the original, with its settings", () => {
    const original = node("a", { selected: true, name: "Unpaid" });
    const [before, copy] = duplicate([original]);
    expect(before).toEqual({ ...original, selected: false });
    expect(copy).toEqual({
      id: "copy-1",
      type: "step",
      position: { x: 140, y: 240 },
      selected: true,
      data: { ...original.data, name: "HTTP_REQUEST_1" },
    });
  });

  it("leaves behind what React Flow measured", () => {
    const measured = { measured: { width: 80, height: 80 }, dragging: false };
    const [, copy] = duplicate([node("a", { selected: true, ...measured })]);
    expect(copy).not.toHaveProperty("measured");
    expect(copy).not.toHaveProperty("dragging");
  });

  it("gives every copy a name of its own", () => {
    const nodes = [
      node("a", { name: "HTTP_REQUEST_1", selected: true }),
      node("b", { name: "HTTP_REQUEST_2", selected: true }),
      node("c", { name: "HTTP_REQUEST_3" }),
    ];
    // The fourth was deleted, and undoing can bring it back.
    const usedNames = [...nodes.map(({ data }) => data.name), "HTTP_REQUEST_4"];
    const names = duplicate(nodes, { usedNames }).map(({ data }) => data.name);
    expect(names.slice(3)).toEqual(["HTTP_REQUEST_5", "HTTP_REQUEST_6"]);
  });

  it("leaves out what may not be copied, and keeps it selected if alone", () => {
    const nodes = [node("trigger", { selected: true })];
    const mayCopy = ({ id }: StepNode) => id !== "trigger";
    expect(duplicate(nodes, { mayCopy })).toBe(nodes);
    const both = duplicate([...nodes, node("a", { selected: true })], {
      mayCopy,
    });
    expect(both.map(({ id }) => id)).toEqual(["trigger", "a", "copy-1"]);
  });
});

describe("selectAllNodes", () => {
  it("selects every step and keeps those that were selected", () => {
    const selected = node("a", { selected: true });
    const result = selectAllNodes([selected, node("b")]);
    expect(result[0]).toBe(selected);
    expect(result.every((each) => each.selected)).toBe(true);
  });

  it("returns the same list when there is nothing to do", () => {
    const nodes = [node("a", { selected: true })];
    expect(selectAllNodes(nodes)).toBe(nodes);
    const none: StepNode[] = [];
    expect(selectAllNodes(none)).toBe(none);
  });
});

describe("shouldSuppressShortcut", () => {
  it("leaves the keys to a field, an editable text or a dialog", () => {
    for (const tag of ["INPUT", "textarea", "SELECT"]) {
      expect(shouldSuppressShortcut(tag, false, false)).toBe(true);
    }
    expect(shouldSuppressShortcut("DIV", true, false)).toBe(true);
    expect(shouldSuppressShortcut("BUTTON", false, true)).toBe(true);
  });

  it("takes them on the canvas", () => {
    expect(shouldSuppressShortcut("DIV", false, false)).toBe(false);
    expect(shouldSuppressShortcut(undefined, false, false)).toBe(false);
  });
});

it("copies only the lines between two steps that were both copied", () => {
  const copies = copiedLines(
    [lineOf("a", "yes", "b"), lineOf("b", null, "c"), lineOf("x", null, "a")],
    new Map([
      ["a", "a2"],
      ["b", "b2"],
    ]),
  );
  expect(copies).toEqual([lineOf("a2", "yes", "b2")]);
});
