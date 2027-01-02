import type { NodeDescription } from "@z8x/core/node-format";
import type { ReactNode } from "react";
import { actionsOf } from "./kind";
import type { Branch } from "./shown-check";

/** What the editor knows about the nodes. The server makes it for the page. */
export interface EditorNodes {
  /** Every version of every node. */
  descriptions: NodeDescription[];
  /** By `keyOfNode`. Each fills the box around it. */
  icons: Record<string, ReactNode>;
  /** The ways out of a step that is new, by `keyOfNewStep`. */
  branches: Record<string, Branch[]>;
}

export const keyOfNode = (node: { type: string; version: number }) =>
  `${node.type}@${node.version}`;

/** A step that does one of several things may begin with that choice. */
export const keyOfNewStep = (
  node: NodeDescription,
  settings: Record<string, unknown> = {},
) => {
  const action = settings[actionsOf(node)?.setting ?? ""];
  return typeof action === "string"
    ? `${keyOfNode(node)}/${action}`
    : keyOfNode(node);
};

/** A new step always gets the newest version of its node. */
export function newestNodes(descriptions: NodeDescription[]) {
  const newest = new Map<string, NodeDescription>();
  for (const node of descriptions) {
    const other = newest.get(node.type);
    if (!other || other.version < node.version) newest.set(node.type, node);
  }
  return newest;
}
