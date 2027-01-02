import type { WorkflowDraft } from "@z8x/core/contracts";
import { describeNodes, type NodeDescription } from "@z8x/core/node-format";
import { checkDraft } from "@z8x/core/references";
import { nodes } from "@z8x/nodes";
import { icons } from "lucide-react";
import type { ReactNode } from "react";
import { actionsOf } from "./lib/kind";
import { type EditorNodes, keyOfNewStep, keyOfNode } from "./lib/nodes";

/**
 * Every node as plain data, with its icon drawn on the server. The browser gets
 * neither a node's code nor a list of icons, and a new node changes nothing here.
 */
export function editorNodes(): EditorNodes {
  const descriptions = describeNodes(nodes);
  return {
    descriptions,
    icons: Object.fromEntries(
      descriptions.map((node) => [keyOfNode(node), iconOf(node.icon)]),
    ),
    branches: newStepBranches(descriptions),
  };
}

/** A file in `public/logos`, or the Lucide icon of this name. */
export function iconOf(name: string): ReactNode {
  if (name.endsWith(".svg")) {
    return (
      // biome-ignore lint/performance/noImgElement: a small file that needs no other sizes
      <img src={`/logos/${name}`} alt="" className="size-full object-contain" />
    );
  }
  const Icon = icons[pascalCase(name) as keyof typeof icons];
  return Icon ? <Icon className="size-full" /> : null;
}

const pascalCase = (name: string) =>
  name
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");

/**
 * The ways out of a step that has just been added. All it may have is the choice of
 * what it does.
 */
function newStepBranches(
  descriptions: NodeDescription[],
): EditorNodes["branches"] {
  const steps: WorkflowDraft["steps"] = descriptions.flatMap((node) => {
    const { type, version } = node;
    const actions = actionsOf(node);
    const starts = (actions?.names ?? []).map(([action]) => ({
      [actions?.setting ?? ""]: action,
    }));
    return [{}, ...starts].map((settings) => ({
      id: keyOfNewStep(node, settings),
      name: type,
      type,
      version,
      connectionId: null,
      settings,
    }));
  });
  return checkDraft({ inputs: [], steps, lines: [] }, nodes).branches;
}
