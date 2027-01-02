import type { Edge } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { addCopies, paste, pasteBy, readCopied } from "./copy-steps";
import { lineOf, type StepNode } from "./draft";
import type { Branch } from "./shown-check";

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
const chosen = { selected: true };
const copiedFrom = (
  nodes: StepNode[],
  edges: Edge[] = [],
  branches: Record<string, Branch[]> = {},
) => ({ nodes: nodes.filter(({ selected }) => selected), edges, branches });

const duplicate = (
  nodes: StepNode[],
  {
    edges = [] as Edge[],
    usedNames = nodes.map(({ data }) => data.name),
    branches = {} as Record<string, Branch[]>,
  } = {},
) => {
  let made = 0;
  return addCopies({ nodes, edges }, copiedFrom(nodes, edges, branches), {
    by: { x: 40, y: 40 },
    usedNames,
    makeId: () => `copy-${++made}`,
  });
};

describe("copies of the selected steps", () => {
  it("are none when nothing is selected", () => {
    expect(duplicate([node("a", { selected: false }), node("b")])).toBeNull();
  });

  it("lie beside the originals, with their settings, and are selected", () => {
    const original = node("a", { ...chosen, name: "Unpaid" });
    const [before, copy] = duplicate([original])?.nodes ?? [];
    expect(before).toEqual({ ...original, selected: false });
    expect(copy).toEqual({
      id: "copy-1",
      type: "step",
      position: { x: 140, y: 240 },
      selected: true,
      data: { ...original.data, name: "HTTP_REQUEST_1" },
    });
  });

  it("leave behind what React Flow measured", () => {
    const measured = { measured: { width: 80, height: 80 }, dragging: false };
    const copy = duplicate([node("a", { ...chosen, ...measured })])?.nodes[1];
    expect(copy).not.toHaveProperty("measured");
    expect(copy).not.toHaveProperty("dragging");
  });

  it("each have a name of their own", () => {
    const nodes = [
      node("a", { name: "HTTP_REQUEST_1", ...chosen }),
      node("b", { name: "HTTP_REQUEST_2", ...chosen }),
      node("c", { name: "HTTP_REQUEST_3" }),
    ];
    // The fourth was deleted, and undoing can bring it back.
    const usedNames = [...nodes.map(({ data }) => data.name), "HTTP_REQUEST_4"];
    const names = duplicate(nodes, { usedNames })?.nodes.map(
      ({ data }) => data.name,
    );
    expect(names?.slice(3)).toEqual(["HTTP_REQUEST_5", "HTTP_REQUEST_6"]);
  });

  it("keep the lines between them, and their ways out", () => {
    const edges = [
      lineOf("a", "yes", "b"),
      lineOf("b", null, "c"),
      lineOf("x", null, "a"),
    ];
    const ways = [{ id: "yes", name: "True" }] as unknown as Branch[];
    const copied = duplicate(
      [node("a", chosen), node("b", chosen), node("c"), node("x")],
      { edges, branches: { a: ways } },
    );
    expect(copied?.edges).toEqual([
      ...edges,
      lineOf("copy-1", "yes", "copy-2"),
    ]);
    expect(copied?.branches).toEqual({ "copy-1": ways, "copy-2": [] });
  });
});

describe("pasteBy", () => {
  const copied = [
    node("a", { position: { x: 0, y: 0 } }),
    node("b", { position: { x: 200, y: 100 } }),
  ];

  it("puts their middle where the pointer is", () => {
    expect(pasteBy({ nodes: [] }, copied, { x: 540, y: 290 })).toEqual({
      x: 400,
      y: 200,
    });
  });

  it("puts them beside the originals, and never over earlier ones", () => {
    const again = node("a2", { position: { x: 40, y: 40 } });
    expect(pasteBy({ nodes: copied }, copied, null)).toEqual({ x: 40, y: 40 });
    expect(pasteBy({ nodes: [...copied, again] }, copied, null)).toEqual({
      x: 80,
      y: 80,
    });
  });
});

describe("paste", () => {
  const typed = (id: string, type: string) => {
    const { data, ...rest } = node(id, chosen);
    return { ...rest, data: { ...data, type } };
  };
  const text = JSON.stringify(
    copiedFrom([typed("m", "manual"), typed("x", "gone"), typed("a", "code")]),
  );
  const options = {
    nodeOf: ({ type }: { type: string }) =>
      type === "gone" ? undefined : { start: type },
    usedNames: [],
  };
  const typesAfter = (nodes: StepNode[]) => {
    const { next, ...rest } = paste(text, null, { nodes, edges: [] }, options);
    return { types: next?.nodes.map(({ data }) => data.type), ...rest };
  };

  it("leaves out steps that are not known any more", () => {
    expect(typesAfter([])).toEqual({
      types: ["manual", "code"],
      isSecondManual: false,
    });
  });

  it("leaves out a second manual trigger, and says so", () => {
    expect(typesAfter([typed("other", "manual")])).toEqual({
      types: ["manual", "code"],
      isSecondManual: true,
    });
  });

  it("adds nothing from another text", () => {
    const canvas = { nodes: [], edges: [] };
    expect(paste("hello", null, canvas, options).next).toBeNull();
  });
});

describe("readCopied", () => {
  it("reads what was copied", () => {
    const copied = copiedFrom([node("a", chosen)]);
    expect(readCopied(JSON.stringify(copied))).toEqual(copied);
  });

  it("refuses anything else", () => {
    const others = [
      "",
      "null",
      "{}",
      '{"nodes":[{}],"edges":[],"branches":{}}',
      '{"nodes":[],"edges":[]}',
    ];
    for (const text of others) expect(readCopied(text)).toBeNull();
  });
});
