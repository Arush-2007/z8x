import type { WorkflowDraft } from "@z8x/core/contracts";
import { expect, it } from "vitest";
import { needsRealEvent } from "./real-event";

const draftOf = (lines: [string, string][], text: string): WorkflowDraft => ({
  inputs: [],
  steps: ["manual", "webhook", "format"].map((id) => ({
    id,
    name: id.toUpperCase(),
    type: id,
    version: 1,
    connectionId: null,
    settings: { text: id === "format" ? text : "" },
  })),
  lines: lines.map(([from, to]) => ({ from, to, branch: null })),
});
const ask = (lines: [string, string][], text = "@<webhook.body>@") =>
  needsRealEvent(draftOf(lines, text), ({ type }) =>
    type === "manual" || type === "webhook" ? type : null,
  );

it("finds a step that uses webhook data and can be started by hand", () => {
  expect(
    ask([
      ["manual", "format"],
      ["webhook", "format"],
    ]),
  ).toEqual({ step: "FORMAT", trigger: "WEBHOOK" });
});

it("finds nothing when only one of the two leads to the step", () => {
  expect(ask([["webhook", "format"]])).toBeNull();
  // The check says that the reference is broken. No real event would help.
  expect(ask([["manual", "format"]])).toBeNull();
});

it("finds nothing when the step uses no data of the webhook", () => {
  expect(
    ask(
      [
        ["manual", "format"],
        ["webhook", "format"],
      ],
      "@<manual.startedAt>@",
    ),
  ).toBeNull();
});
