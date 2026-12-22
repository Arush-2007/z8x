import { type WorkflowDraft, workflowDraft } from "@z8x/core/contracts";
import { inputItems, type NodeTools } from "@z8x/core/node-format";
import { prepareVersion, resolveSettings } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";

const step = (id: string, type: string, settings = {}) => ({
  id,
  name: id,
  type,
  version: 1,
  settings,
});

const total = { formula: "price * 1.18", values: { price: "@<order.body>@" } };

function draft(calculator: object, switchBranch = "big"): WorkflowDraft {
  const big = {
    id: "big",
    name: "Big",
    value: "@<total.result>@",
    operator: "greater_than",
    compareTo: "1000",
  };
  return workflowDraft.parse({
    inputs: [],
    steps: [
      step("order", "webhook-trigger"),
      step("total", "calculator", calculator),
      step("size", "switch", { cases: [big] }),
      step("message", "combine-items", { line: "Total @<total.result>@" }),
    ],
    lines: [
      { from: "order", to: "total" },
      { from: "total", to: "size" },
      { from: "size", to: "message", branch: switchBranch },
    ],
  });
}

test("the nodes can be published together", () => {
  expect(prepareVersion(draft(total), nodes).usedBy).toEqual({
    order: ["total"],
    total: ["size", "message"],
  });
  expect(() => prepareVersion(draft(total, "small"), nodes)).toThrow(
    "leaves by the branch “small”, which does not exist",
  );
  expect(() =>
    prepareVersion(draft({ formula: "@<order.body>@ * 1.18" }), nodes),
  ).toThrow("reference inside its setting “formula”");
});

test("a value from an earlier step reaches a formula as a number", async () => {
  const calculator = nodes.find("calculator", 1);
  if (!calculator?.run) throw new Error("There is a calculator");
  const outputs = new Map([
    ["order", { items: [{ body: "₹1,000" }], origins: [[]] }],
  ]);
  const settings = resolveSettings(calculator, total, ["order", 0], {
    outputs,
    inputs: {},
  });
  expect(
    await calculator.run({
      items: inputItems([
        { input: calculator.input.parse(settings), key: "a" },
      ]),
      connection: null,
      tools: {} as NodeTools,
      resumed: null,
    }),
  ).toMatchObject({ items: [{ data: { result: 1180 } }] });
});
