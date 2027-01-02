import type { WorkflowBox } from "@z8x/core/contracts";
import { describe, expect, it } from "vitest";
import {
  boxStatus,
  foldedRect,
  frameOf,
  grouped,
  movedLines,
  openRect,
  seenOf,
  sharedBox,
  throughBoxes,
} from "./boxes";

const at = (id: string, x: number, y = 0) => ({ id, position: { x, y } });
const line = (source: string, target: string) => ({
  id: `${source}>${target}`,
  source,
  target,
});
const box = (
  steps: string[],
  over: Partial<WorkflowBox> = {},
): WorkflowBox => ({
  id: "box",
  name: "Jobs",
  colour: "teal",
  isFolded: true,
  steps,
  ...over,
});
// The line comes in at b, which is not the highest step.
const nodes = [
  at("a", 0, 50),
  at("b", 200, 50),
  at("c", 400, -50),
  at("d", 900),
];
const edges = [line("a", "b"), line("b", "c"), line("c", "d")];

describe("where a box is", () => {
  it("is around all of its steps while it is open", () => {
    const { x, y, width, height } = openRect([at("b", 200, 50), at("c", 400)]);
    expect(x).toBeLessThan(200);
    expect(y).toBeLessThan(0);
    expect(x + width).toBeGreaterThan(480);
    expect(y + height).toBeGreaterThan(130);
  });

  it("is level with its first step while it is folded", () => {
    const steps = nodes.slice(1, 3);
    const { x, y, height } = foldedRect("Jobs", steps, edges);
    expect(x).toBe(openRect(steps).x);
    expect(y + height / 2).toBe(50 + 40);
  });
});

describe("a folded box", () => {
  it("stands for its steps", () => {
    const seen = seenOf({ nodes, edges }, [box(["b", "c"])]);
    expect(seen.nodes.map(({ id }) => id)).toEqual(["a", "d", "box"]);
    expect(seen.edges.map(({ source, target }) => [source, target])).toEqual([
      ["a", "box"],
      ["box", "d"],
    ]);
  });

  it("takes the lines that come and go, and hides those inside", () => {
    const moved = movedLines({ nodes, edges }, [box(["b", "c"])]);
    const rect = foldedRect("Jobs", nodes.slice(1, 3), edges);
    expect(moved).toEqual({
      "a>b": { to: { x: rect.x, y: 90 } },
      "b>c": null,
      "c>d": { from: { x: rect.x + rect.width, y: 90 } },
    });
  });

  it("changes nothing while it is open", () => {
    const open = [box(["b", "c"], { isFolded: false })];
    expect(movedLines({ nodes, edges }, open)).toEqual({});
    expect(seenOf({ nodes, edges }, open)).toEqual({ nodes, edges });
  });
});

describe("grouped", () => {
  it("gives each new box its own name and colour", () => {
    const one = grouped(undefined, ["a"], "1");
    const two = grouped(one, ["b"], "2");
    expect(two.map(({ name, colour }) => [name, colour])).toEqual([
      ["Box 1", "teal"],
      ["Box 2", "purple"],
    ]);
  });

  it("takes the steps out of the boxes they were in", () => {
    const boxes = [box(["a", "b"]), box(["c"], { id: "gone" })];
    expect(
      grouped(boxes, ["b", "c"], "new").map(({ id, steps }) => [id, steps]),
    ).toEqual([
      ["box", ["a"]],
      ["new", ["b", "c"]],
    ]);
  });
});

it("gives a new step the box of both its neighbours", () => {
  const boxes = [box(["a", "b"], { isFolded: false })];
  expect(sharedBox(boxes, "a", "b")?.id).toBe("box");
  expect(sharedBox(boxes, "b", "c")).toBeUndefined();
  expect(sharedBox(boxes, "b")?.id).toBe("box");
  expect(sharedBox([box(["a", "b"])], "b")).toBeUndefined();
});

it("tells what matters most in a folded box", () => {
  const none = () => false;
  const status = (states: Parameters<typeof boxStatus>[1], problem = none) =>
    boxStatus(["a", "b"], states, problem).text;
  expect(status({ a: "success", b: "error" })).toBe("1 failed");
  expect(status({ a: "waiting", b: "loading" })).toBe("1 waiting");
  expect(status({ a: "success" }, () => true)).toBe("2 not set up");
  expect(status({ a: "success", b: "skipped" })).toBe("1 done");
  expect(status({ a: "skipped", b: "skipped" })).toBe("Skipped");
  expect(status({})).toBe("");
});

describe("a step beside a folded box", () => {
  const joined = ({ source, target }: { source: string; target: string }) =>
    line(source, target);

  it("goes behind the box, and its line leaves the last step", () => {
    const next = throughBoxes(
      { nodes, edges: edges.slice(0, 2) },
      [box(["b", "c"])],
      { source: "c" },
      (seen) => {
        // The box is as high as a step there.
        expect(seen.nodes.find(({ id }) => id === "box")?.position.y).toBe(50);
        return {
          nodes: [...seen.nodes, { id: "new", position: { x: 900, y: 50 } }],
          edges: [...seen.edges, line("box", "new")],
        };
      },
      joined,
    );
    expect(next.nodes).toEqual([
      ...nodes,
      { id: "new", position: { x: 900, y: 50 } },
    ]);
    expect(next.edges.map(({ id }) => id)).toEqual(["a>b", "b>c", "c>new"]);
  });

  it("goes into a line, and the box moves with all its steps", () => {
    const next = throughBoxes(
      { nodes, edges },
      [box(["b", "c"])],
      { source: "a", target: "b" },
      (seen) => ({
        nodes: [
          ...seen.nodes.map((node) =>
            node.id === "box"
              ? {
                  ...node,
                  position: { ...node.position, x: node.position.x + 30 },
                }
              : node,
          ),
          { id: "new", position: { x: 1, y: 2 } },
        ],
        edges: seen.edges.flatMap((edge) =>
          edge.id === "a>b" ? [line("a", "new"), line("new", "box")] : [edge],
        ),
      }),
      joined,
    );
    const by = (id: string) =>
      (next.nodes.find((node) => node.id === id)?.position.x ?? 0) -
      (nodes.find((node) => node.id === id)?.position.x ?? 0);
    expect(["a", "b", "c", "d"].map(by)).toEqual([0, 30, 30, 0]);
    // The order of the lines is saved, so the new ones are where the old one was.
    expect(next.edges.map(({ id }) => id)).toEqual([
      "a>new",
      "new>b",
      "b>c",
      "c>d",
    ]);
  });
});

it("frames what is seen between the bars, never larger than asked", () => {
  const area = { width: 1000, height: 720 };
  const small = { x: 100, y: 100, width: 100, height: 100 };
  expect(frameOf([small], area, 1)).toEqual({ x: 350, y: 170, zoom: 1 });
  const wide = { ...small, width: 1680 };
  expect(frameOf([wide], area, 1).zoom).toBe(0.5);
});
