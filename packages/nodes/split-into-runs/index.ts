import { limits } from "@z8x/core/limits";
import { defineNode, shown, z } from "@z8x/core/node-format";

const { splitItemsPerRun } = limits;

/** Everything after it happens once for each item, in a run of its own. */
export default defineNode({
  type: "split-into-runs",
  version: 1,
  name: "Split into Runs",
  description:
    "Give each item a run of its own, so one that fails or waits does not hold up the others",
  icon: "list-tree",
  iconColour: "amber",
  input: z
    .object({})
    .describe(
      `Everything after this step happens in a run of its own for each item. If one fails or waits, the others still go on. The runs go one after another, in the order of the items, and start when the other paths of this run are done. All of them count as one run of your month for every ${splitItemsPerRun} items.`,
    ),
  output: z.object({
    number: z.number().meta(shown({ title: "Number of the item, from 1" })),
    count: z.number().meta(shown({ title: "How many items there are" })),
  }),
  dashboard: {
    about: "Split",
    numbers: [
      { count: "items", one: "run made", many: "runs made" },
      { count: "runs-worked", one: "of them worked", many: "of them worked" },
      { count: "runs-failed", one: "of them failed", many: "of them failed" },
    ],
    lines: [
      {
        label: "Split",
        text: "split into {items|run|runs}, {worked} worked",
      },
    ],
  },
  sideEffect: "none",
  splits: true,
  run: ({ items }) => ({
    outcome: "split",
    items: items.map((item, index) =>
      item.output({ number: index + 1, count: items.length }),
    ),
  }),
});
