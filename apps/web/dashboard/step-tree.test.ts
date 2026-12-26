import { expect, test } from "vitest";
import { stepTree, type TreeStep, wayTo } from "./step-tree";

/** The branches of the steps whose name begins with `?`. */
const branches: Record<string, string[]> = {
  "?found": ["yes", "no"],
  "?city": ["delhi", "mumbai", "otherwise"],
};

function treeOf(lines: string[]) {
  const read = lines.map((line) => {
    const [start = "", to = ""] = line.split(" > ");
    const [from = "", branch = null] = start.split(":");
    return { from, to, branch };
  });
  const ids = new Set(read.flatMap(({ from, to }) => [from, to]));
  const steps = [...ids].map((id) => ({
    id,
    name: id,
    type: "any",
    version: 1,
    settings: {},
    connectionId: null,
  }));
  return stepTree({ steps, lines: read } as never, (id) => branches[id] ?? []);
}

/** Such as `a ?found[yes: b | no: ] c`. */
const asText = (steps: TreeStep[]): string =>
  steps
    .map(({ id, branches }) =>
      branches.length === 0
        ? id
        : `${id}[${branches
            .map(({ id, steps }) => `${id}: ${asText(steps)}`)
            .join(" | ")}]`,
    )
    .join(" ");

test("what one branch leads to stands under it, and what follows after it", () => {
  const tree = treeOf([
    "form > ?found",
    "?found:yes > read",
    "read > write",
    "?found:no > write",
    "write > mail",
  ]);
  expect(asText(tree)).toBe("form ?found[yes: read | no: ] write mail");
});

test("a branch inside a branch", () => {
  const tree = treeOf([
    "form > ?found",
    "?found:yes > ?city",
    "?city:delhi > a",
    "?city:mumbai > b",
    "a > together",
    "b > together",
    "?found:no > c",
  ]);
  expect(asText(tree)).toBe(
    "form ?found[yes: ?city[delhi: a | mumbai: b | otherwise: ] together | no: c]",
  );
  expect([...wayTo(tree, "b")]).toEqual([
    ["?found", "yes"],
    ["?city", "mumbai"],
  ]);
  expect([...wayTo(tree, "form")]).toEqual([]);
});

test("a step that two triggers lead to stands under no branch", () => {
  const tree = treeOf([
    "form > ?found",
    "?found:yes > mail",
    "schedule > mail",
  ]);
  expect(asText(tree)).toBe("form ?found[yes:  | no: ] schedule mail");
});
