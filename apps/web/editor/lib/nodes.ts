import type { NodeDescription } from "@z8x/core/node-format";
import type { ReactNode } from "react";
import type { Branch } from "./shown-check";

/** What the editor knows about the nodes. The server makes it for the page. */
export interface EditorNodes {
  /** Every version of every node. */
  descriptions: NodeDescription[];
  /** By `keyOfNode`. Each fills the box around it. */
  icons: Record<string, ReactNode>;
  /** The ways out of a step that has no settings yet, by `keyOfNode`. */
  branches: Record<string, Branch[]>;
}

export const keyOfNode = (node: { type: string; version: number }) =>
  `${node.type}@${node.version}`;

/** A new step always gets the newest version of its node. */
export function newestNodes(descriptions: NodeDescription[]) {
  const newest = new Map<string, NodeDescription>();
  for (const node of descriptions) {
    const other = newest.get(node.type);
    if (!other || other.version < node.version) newest.set(node.type, node);
  }
  return newest;
}
