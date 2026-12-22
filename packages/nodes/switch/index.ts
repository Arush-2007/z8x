import { defineNode, z } from "@z8x/core/node-format";
import { comparison, matches } from "./compare";

/** The branch of items that fit no case. */
const OTHERWISE = "otherwise";

const oneCase = comparison.extend({
  /** Names the branch, so it never changes, also when the case is renamed. */
  id: z
    .string("Each case needs an id")
    .min(1, "Each case needs an id")
    .refine((id) => id !== OTHERWISE, `A case cannot have the id ${OTHERWISE}`),
  name: z.string("Name each case").min(1, "Name each case"),
});

/** Sorts the items of a list into branches: each goes to the first case it fits. */
export default defineNode({
  type: "switch",
  version: 1,
  name: "Switch",
  input: z.object({
    cases: z
      .array(oneCase, "Add at least one case")
      .min(1, "Add at least one case")
      .refine(
        (cases) => new Set(cases.map(({ id }) => id)).size === cases.length,
        "Two cases have the same id",
      ),
  }),
  /** The name of the case, or `otherwise`. */
  output: z.object({ matched: z.string() }),
  sideEffect: "none",
  branches: ({ cases }) => [
    ...(Array.isArray(cases) ? cases.flatMap(idOf) : []),
    OTHERWISE,
  ],
  run: ({ items }) => ({
    items: items.map((item) => {
      const found = item.input.cases.find(matches);
      return item.output(
        { matched: found?.name ?? OTHERWISE },
        { branch: found?.id ?? OTHERWISE },
      );
    }),
  }),
});

/** The settings of a draft may still be incomplete. */
function idOf(saved: unknown): string[] {
  const { id } = (saved ?? {}) as { id?: unknown };
  return typeof id === "string" && id !== "" ? [id] : [];
}
