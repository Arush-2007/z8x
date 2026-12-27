import type { JsonObject, WorkflowStep } from "@z8x/core/contracts";
import { describeNodes } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { followNames } from "./follow-names";

const descriptions = describeNodes(nodes);
const nodeOf = ({ type, version }: WorkflowStep) =>
  descriptions.find((node) => node.type === type && node.version === version);

const aStep = (id: string, version: number, settings: JsonObject) => ({
  id,
  name: id.toUpperCase(),
  type: "format-text",
  version,
  connectionId: null,
  settings,
});
const clean = (...names: [string, string][]) =>
  aStep("clean", 2, {
    values: names.map(([id, name]) => ({ id, name, text: "a" })),
  });
const uses = (text: string) => aStep("next", 1, { text });

const save = (before: WorkflowStep, now: WorkflowStep, text: string) =>
  followNames(
    {
      inputs: [],
      lines: [],
      steps: [now, uses(text)],
      runName: { stepId: "clean", path: "values.BILL" },
    },
    before,
    nodeOf,
  );

test("references follow a value that gets another name", () => {
  const next = save(
    clean(["1", "BILL"], ["2", "NAME"], ["3", "S. No."]),
    // Two names change places, and the last value is gone.
    clean(["2", "BILL"], ["1", "NAME"]),
    "@<clean.values.BILL>@ @<clean.values.NAME>@ @<clean.values.S. No.>@ @<other.values.BILL>@",
  );
  expect(next?.steps[1]?.settings.text).toBe(
    "@<clean.values.NAME>@ @<clean.values.BILL>@ @<clean.values.S. No.>@ @<other.values.BILL>@",
  );
  expect(next?.runName?.path).toBe("values.NAME");
});

test("nothing changes when no name did, or while one is empty", () => {
  const before = clean(["1", "BILL"]);
  const text = "@<clean.values.BILL>@";
  expect(save(before, clean(["2", "NEW"], ["1", "BILL "]), text)).toBeNull();
  expect(save(before, clean(["1", " "]), text)).toBeNull();
  expect(save(uses("a"), uses("b"), text)).toBeNull();
});
