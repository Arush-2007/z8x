import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { stepsIn } from "./setup-text";

const textOf = (type: string) => {
  const start = nodes.find(type, 1)?.start;
  if (start?.kind !== "webhook") throw new Error(`${type} has no webhook`);
  return start.setupText?.({ address: "https://a.example", secret: "s" }) ?? "";
};

test("finds how to paste the script of Google Form", () => {
  expect(stepsIn(textOf("google-form"))).toEqual([
    expect.stringContaining("Apps Script"),
    expect.stringContaining("save it"),
    expect.stringContaining("press Run"),
  ]);
});

test("finds none in a text that a person reads as it is", () => {
  expect(stepsIn(textOf("webhook-trigger"))).toEqual([]);
  expect(stepsIn("run();\n// 1. Not at the beginning")).toEqual([]);
});
