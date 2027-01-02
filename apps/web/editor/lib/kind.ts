import type { NodeDescription } from "@z8x/core/node-format";

/** A node that does several things lets the person choose one in its title. */
export interface Actions {
  setting: string;
  /** In the order they are listed, with what people read for them. */
  names: [action: string, name: string][];
}

export function actionsOf({ input }: NodeDescription): Actions | null {
  for (const [setting, { field }] of Object.entries(input.properties ?? {})) {
    if (field?.kind === "choice" && field.look === "title") {
      return { setting, names: Object.entries(field.names) };
    }
  }
  return null;
}

/** The line below a step's name: what it does, or else what it is. */
export function kindOf(
  node: NodeDescription,
  settings: Record<string, unknown>,
): string {
  const actions = actionsOf(node);
  if (!actions) return node.name;
  const chosen = actions.names.find(
    ([action]) => action === settings[actions.setting],
  );
  // While nothing is saved, the panel starts with the first one.
  return (chosen ?? actions.names[0])?.[1] ?? node.name;
}

/**
 * The order of a list of steps: first what needs no login and what does the most,
 * and then by name.
 */
export const inListOrder = (nodes: Iterable<NodeDescription>) => {
  const rank = (node: NodeDescription) =>
    node.start === "manual" || actionsOf(node) ? 0 : 1;
  return [...nodes].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
};
