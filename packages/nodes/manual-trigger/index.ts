import { defineNode, z } from "@z8x/core/node-format";

/** Starts when a person presses “Run”. */
export default defineNode({
  type: "manual-trigger",
  version: 1,
  name: "Start by hand",
  input: z.object({}),
  output: z.object({}),
  start: { kind: "manual" },
});
