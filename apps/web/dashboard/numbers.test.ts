import { asSetIn } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { inWords, keptToCountBy, numberOf, onBranch } from "./numbers";
import { linesUpTo } from "./runs-chart";

const line = {
  branch: null,
  kept: null,
  done: 1,
  items: 1,
  arrived: 1,
};
function nodeIn(type: string) {
  const node = nodes.find(type, 1);
  if (!node) throw new Error(`There is no ${type}`);
  return asSetIn(node, {});
}
function wordsOf(
  type: string,
  lines: Partial<Record<keyof typeof line, number | string | null>>[],
) {
  const node = nodeIn(type);
  const all = lines.map((one) => ({ ...line, ...one })) as (typeof line)[];
  return inWords(
    (node.dashboard?.numbers ?? []).map((one) => ({
      one,
      number: numberOf(one, node, all, 0),
    })),
  );
}

test("a sheet says how many rows were added and changed", () => {
  const rows = [
    { kept: "added", items: 8 },
    { kept: "changed", items: 43 },
  ];
  expect(wordsOf("google-sheets-trigger", rows)).toBe(
    "8 rows added, 43 changed",
  );
  expect(wordsOf("google-sheets-trigger", [{ kept: "changed" }])).toBe(
    "1 row changed",
  );
  expect(wordsOf("google-sheets-trigger", [])).toBeNull();
  expect(keptToCountBy(nodeIn("google-sheets-trigger"))).toBe("change");
});

test("an email that could not be sent does not count", () => {
  expect(wordsOf("gmail-send", [{ done: 14 }])).toBe("14 emails sent");
  expect(wordsOf("gmail-send", [{ done: 0, items: 0 }])).toBeNull();
});

test("a branch counts the items that took it", () => {
  const node = nodeIn("condition");
  const lines = [
    { ...line, branch: "true", items: 3 },
    { ...line, branch: "false", items: 2 },
  ];
  expect(onBranch(node, lines, "true")).toBe(3);
});

test("numbers in thousands are written as in India", () => {
  const one = { count: "done", one: "email", many: "emails" } as const;
  expect(inWords([{ one, number: 123456 }])).toBe("1,23,456 emails");
});

test("the lines of the chart stand at whole numbers", () => {
  expect(linesUpTo(0)).toEqual([0, 1]);
  for (const most of [1, 2, 3, 5, 7, 12, 99, 101, 2_345]) {
    const lines = linesUpTo(most);
    expect(lines.at(-1)).toBeGreaterThanOrEqual(most);
    expect(lines.every(Number.isInteger)).toBe(true);
    expect(lines.length).toBeLessThanOrEqual(6);
  }
});
