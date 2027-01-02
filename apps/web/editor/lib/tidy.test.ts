import type { Edge } from "@xyflow/react";
import type { WorkflowBox } from "@z8x/core/contracts";
import { describe, expect, it } from "vitest";
import { type Rect, rectOf, stepsIn } from "./boxes";
import { lineOf, type StepNode } from "./draft";
import { tidyNodes } from "./tidy";
import { listHeight, wayOffset, waysOf } from "./ways";

/** Steps by id, with their ways out. Places are where a person may have left them. */
function canvasOf(steps: Record<string, string>, lines: string[]) {
  const nodes = Object.entries(steps).map(
    ([id, ways], index): StepNode => ({
      id,
      type: "step",
      position: { x: index * 37, y: 5 - index * 11 },
      data: {
        name: `Step_${id}`,
        type: ways,
        version: 1,
        connectionId: null,
        settings: {},
      },
    }),
  );
  const edges = lines.map((line) => {
    const [from = "", to = ""] = line.split(" > ");
    const [source = "", way = null] = from.split(":");
    return lineOf(source, way, to);
  });
  return { nodes, edges };
}
const waysFrom = ({ data }: StepNode) =>
  waysOf(
    [...data.type].map((id) => ({ id, name: id })),
    [],
    data,
  );
const tidy = (canvas: { nodes: StepNode[]; edges: Edge[] }) => {
  const nodes = tidyNodes(canvas, {
    waysFrom,
    kindOf: () => "Code",
    canvas: { width: 1300, height: 700 },
  });
  const find = (id: string) => {
    const node = (nodes ?? canvas.nodes).find((node) => node.id === id);
    if (!node) throw new Error(id);
    return node;
  };
  return {
    nodes,
    find,
    /** How much lower a step is than the way out that leads to it. */
    bend: (list: string, way: string, to: string) => {
      const ways = waysFrom(find(list));
      const index = ways.findIndex(({ id }) => id === way);
      return (
        find(to).position.y - find(list).position.y - wayOffset(ways, index)
      );
    },
  };
};

const eight = [..."abcdefgh"];

describe("a list with a step behind each way", () => {
  const canvas = canvasOf(
    {
      start: "",
      list: "abcdefgh",
      ...Object.fromEntries(eight.map((id) => [`to-${id}`, ""])),
    },
    // Drawn from the last to the first.
    [
      "start > list",
      ...eight.toReversed().map((id) => `list:${id} > to-${id}`),
    ],
  );

  it("has only straight lines", () => {
    const { find, bend } = tidy(canvas);
    for (const id of eight) expect(bend("list", id, `to-${id}`)).toBe(0);
    expect(find("start").position.y).toBe(find("list").position.y);
    expect(listHeight(waysFrom(find("list")))).toBe(109 + 7 * 110 + 55);
  });

  it("is tidy afterwards", () => {
    const { nodes } = tidy(canvas);
    if (!nodes) throw new Error();
    expect(tidy({ ...canvas, nodes }).nodes).toBeNull();
  });
});

it("gives a path as much room as the steps behind it need", () => {
  const { find, bend } = tidy(
    canvasOf(
      { list: "abc", a1: "xy", a2: "", a3: "", a4: "", b1: "", b2: "", c1: "" },
      [
        "list:a > a1",
        "a1:x > a2",
        "a1:y > a3",
        "a1:y > a4",
        "list:b > b1",
        "b1 > b2",
        "list:c > c1",
      ],
    ),
  );
  for (const id of ["a", "b", "c"]) expect(bend("list", id, `${id}1`)).toBe(0);
  const rows = find("list").data.rows ?? {};
  expect((rows.b ?? 0) - (rows.a ?? 0)).toBeGreaterThan(140);
  expect(bend("list", "b", "b2")).toBe(0);
});

it("keeps rows low that have no step of their own", () => {
  const { find, bend } = tidy(
    canvasOf({ list: "abcd", one: "", two: "" }, [
      "list:a > one",
      "list:b > one",
      "list:d > two",
    ]),
  );
  const { a = 0, b = 0, c = 0, d = 0 } = find("list").data.rows ?? {};
  expect([b - a, c - b, d - c]).toEqual([73, 36, 71]);
  expect(bend("list", "a", "one")).toBe(0);
  expect(bend("list", "d", "two")).toBe(0);
});

it("does not stretch a step that is no list, and forgets rows it had as one", () => {
  const canvas = canvasOf({ fork: "ab", one: "", two: "" }, [
    "fork:a > one",
    "fork:b > two",
  ]);
  const [fork, ...others] = canvas.nodes as [StepNode, ...StepNode[]];
  const was = { ...fork, data: { ...fork.data, rows: { a: 100, b: 300 } } };
  const { find } = tidy({ ...canvas, nodes: [was, ...others] });
  expect(find("fork").data).toEqual(fork.data);
});

describe("boxes", () => {
  const canvas = canvasOf(
    { start: "", list: "abc", a1: "yn", a2: "", a3: "", b1: "", b2: "", c: "" },
    [
      "start > list",
      "list:a > a1",
      "a1:y > a2",
      "a1:n > a3",
      "list:b > b1",
      "b1 > b2",
      "b2 > c",
    ],
  );
  const boxOf = (id: string, isFolded: boolean, steps: string[]) =>
    ({ id, name: id, colour: "teal", isFolded, steps }) satisfies WorkflowBox;
  const place = (isFolded: boolean) => {
    const boxes = [
      boxOf("A", isFolded, ["a1", "a2", "a3"]),
      boxOf("B", isFolded, ["b1", "b2"]),
    ];
    const options = {
      waysFrom,
      kindOf: () => "Code",
      canvas: { width: 1300, height: 700 },
      boxes,
    };
    const nodes = tidyNodes(canvas, options) ?? canvas.nodes;
    const rects = boxes.map((box) =>
      rectOf(box, stepsIn(box, nodes), canvas.edges),
    );
    return { nodes, rects, again: tidyNodes({ ...canvas, nodes }, options) };
  };
  const overlap = (a: Rect, b: Rect) =>
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height;

  for (const isFolded of [false, true]) {
    it(`stand apart from everything else while ${isFolded ? "folded" : "open"}`, () => {
      const { nodes, rects, again } = place(isFolded);
      const [a, b] = rects;
      if (!a || !b) throw new Error("A box is missing");
      expect(overlap(a, b)).toBe(false);
      for (const { id, position } of nodes) {
        if (!["start", "list", "c"].includes(id)) continue;
        const step = { ...position, width: 80, height: 130 };
        expect([id, rects.some((rect) => overlap(rect, step))]).toEqual([
          id,
          false,
        ]);
      }
      // A tidy canvas stays as it is.
      expect(again).toBeNull();
    });
  }

  it("have their first step level with the way that leads to them", () => {
    const { nodes } = place(false);
    const y = (id: string) =>
      nodes.find((node) => node.id === id)?.position.y ?? Number.NaN;
    const list = nodes.find(({ id }) => id === "list");
    if (!list) throw new Error("The list is missing");
    const ways = waysFrom(list);
    expect(y("a1") - y("list") - wayOffset(ways, 0)).toBe(0);
    expect(y("b1") - y("list") - wayOffset(ways, 1)).toBe(0);
  });
});
