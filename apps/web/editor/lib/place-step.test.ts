import { describe, expect, it } from "vitest";
import { lineOf, type StepNode } from "./draft";
import { addAfter, freePlace, insertInLine } from "./place-step";

const node = (id: string, x: number, y = 0): StepNode => ({
  id,
  type: "step",
  position: { x, y },
  data: {
    name: id,
    type: "format-text",
    version: 1,
    connectionId: null,
    settings: {},
  },
});
const line = (source: string, target: string, branch: string | null = null) =>
  lineOf(source, branch, target);
const placeIn = (nodes: StepNode[], id: string) =>
  nodes.find((one) => one.id === id)?.position;

describe("insertInLine", () => {
  const edges = [
    line("a", "b", "yes"),
    line("a", "x", "no"),
    line("b", "c"),
    line("x", "y"),
  ];
  const canvas = (gap: number) => ({
    nodes: [
      node("a", 0),
      node("b", gap),
      node("c", gap + 150, 40),
      node("x", 150, 200),
      node("y", 300, 200),
    ],
    edges,
  });
  const insert = (gap: number) =>
    insertInLine(canvas(gap), edges[0]?.id ?? "", node("new", 0), "first");

  it("moves only the later steps of the same path, all by the same amount", () => {
    const { nodes } = insert(150);
    const moved = (placeIn(nodes, "b")?.x ?? 0) - 150;
    expect(moved).toBeGreaterThan(0);
    expect(placeIn(nodes, "c")).toEqual({ x: 300 + moved, y: 40 });
    for (const [id, place] of [
      ["a", { x: 0, y: 0 }],
      ["x", { x: 150, y: 200 }],
      ["y", { x: 300, y: 200 }],
    ] as const) {
      expect(placeIn(nodes, id)).toEqual(place);
    }
    const x = placeIn(nodes, "new")?.x ?? 0;
    expect(x).toBeGreaterThanOrEqual(220);
    expect(placeIn(nodes, "b")?.x).toBe(x + 220);
  });

  it("moves nothing when there is enough room", () => {
    const { nodes } = insert(600);
    expect(placeIn(nodes, "b")?.x).toBe(600);
    expect(placeIn(nodes, "new")).toEqual({ x: 300, y: 0 });
  });

  it("puts both new lines in the place of the old one", () => {
    // The order of the lines is saved, and decides what runs first.
    expect(
      insert(150).edges.map(({ source, sourceHandle, target }) => [
        source,
        sourceHandle,
        target,
      ]),
    ).toEqual([
      ["a", "yes", "new"],
      ["new", "first", "b"],
      ["a", "no", "x"],
      ["b", null, "c"],
      ["x", null, "y"],
    ]);
  });

  it("changes nothing when the line is gone", () => {
    const before = canvas(150);
    expect(insertInLine(before, "gone", node("new", 0), null)).toEqual(before);
  });
});

it("adds a step behind a way out, where no other step is", () => {
  const nodes = [node("a", 0), node("b", 220)];
  const from = { id: "a", branch: "no", offset: 0 };
  const added = addAfter({ nodes, edges: [] }, from, node("new", 0));
  const place = placeIn(added.nodes, "new");
  expect(place?.x).toBe(220);
  // Below the name of the step that is there.
  expect(place?.y).toBeGreaterThanOrEqual(120);
  expect(added.edges).toEqual([line("a", "new", "no")]);
});

it("takes the wanted place when it is free", () => {
  expect(freePlace([node("a", 0)], { x: 300, y: 10 })).toEqual({
    x: 300,
    y: 10,
  });
});

it("keeps off a line that it does not belong to", () => {
  const nodes = [node("a", 0), node("b", 600, 90)];
  const place = freePlace(nodes, { x: 300, y: 30 }, [line("a", "b")]);
  expect(place.x).toBe(300);
  // The line runs at 126 at its lowest.
  expect(place.y).toBeGreaterThan(126);
});
