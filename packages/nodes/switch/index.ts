import { comparison, matches } from "@z8x/core/compare";
import { defineNode, NodeError, shown, z } from "@z8x/core/node-format";

/** The branch of items that fit no case. */
const OTHERWISE = "otherwise";

const oneCase = z.object({
  /** Names the branch, so it never changes, also when the case is renamed. */
  id: z
    .string("Each case needs an id")
    .min(1, "Each case needs an id")
    .refine((id) => id !== OTHERWISE, `A case cannot have the id ${OTHERWISE}`),
  name: z
    .string("Name each case")
    .min(1, "Name each case")
    .meta(
      shown({
        title: "Name",
        field: { kind: "text", placeholder: "Case 1" },
      }),
    ),
  ...comparison.shape,
});

/** Sorts the items of a list into branches: each goes to the first case it fits. */
export default defineNode({
  type: "switch",
  version: 1,
  name: "Switch",
  description: "Route to one of several branches by matching cases in order",
  icon: "split",
  iconColour: "amber",
  input: z
    .object({
      cases: z
        .array(oneCase, "Add at least one case")
        .min(1, "Add at least one case")
        .refine(
          (cases) => new Set(cases.map(({ id }) => id)).size === cases.length,
          "Two cases have the same id",
        )
        .meta(
          shown({
            title: "Cases",
            field: { kind: "list", itemName: "case", idSetting: "id" },
          }),
        ),
    })
    .describe(
      "Route the workflow to a different branch depending on which case matches first. Anything that matches no case takes the way “Otherwise”.",
    ),
  /** The name of the case, or `otherwise`. */
  output: z.object({
    matched: z.string().meta(shown({ title: "Matched branch" })),
  }),
  dashboard: { about: "Switch" },
  sideEffect: "none",
  branches: ({ cases }) => [
    ...(Array.isArray(cases) ? cases.flatMap(idOf) : []),
    OTHERWISE,
  ],
  branchNames: ({ cases }) => ({
    ...Object.fromEntries(
      (Array.isArray(cases) ? cases : []).flatMap((saved, index) =>
        idOf(saved).map((id) => [id, nameOf(saved) || `Case ${index + 1}`]),
      ),
    ),
    [OTHERWISE]: "Otherwise",
  }),
  run: ({ items, tools }) => ({
    items: items.map((item) => {
      try {
        const found = item.input.cases.find((one) =>
          matches(one, tools.timeZone),
        );
        return item.output(
          { matched: found?.name ?? OTHERWISE },
          { branch: found?.id ?? OTHERWISE },
        );
      } catch (error) {
        if (error instanceof NodeError) return item.fail(error);
        throw error;
      }
    }),
  }),
});

/** The settings of a draft may still be incomplete. */
function idOf(saved: unknown): string[] {
  const { id } = (saved ?? {}) as { id?: unknown };
  return typeof id === "string" && id !== "" ? [id] : [];
}

function nameOf(saved: unknown): string {
  const { name } = (saved ?? {}) as { name?: unknown };
  return typeof name === "string" ? name.trim() : "";
}
