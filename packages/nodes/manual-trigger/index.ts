import { defineNode, z } from "@z8x/core/node-format";

/** Starts when a person presses “Run”. */
export default defineNode({
  type: "manual-trigger",
  version: 1,
  name: "Trigger manually",
  description:
    "Runs the flow on clicking a button. Good for getting started quickly",
  icon: "mouse-pointer",
  input: z
    .object({})
    .describe(
      "Used to manually execute a workflow, no configuration available.",
    ),
  output: z.object({}),
  dashboard: {
    about: "Start",
    lines: [{ label: "Started", text: "started by hand" }],
    numbers: [{ count: "done", one: "start by hand", many: "starts by hand" }],
  },
  start: { kind: "manual" },
});
