import type { AnyNode } from "./define-node";

export interface NodeList {
  all: readonly AnyNode[];
  find(type: string, version: number): AnyNode | undefined;
}

/** What a node's folder exports by default: one version, or every version kept. */
export type NodeFolder = AnyNode | AnyNode[];

/** Builds the list of nodes. The keys are folder names. */
export function nodeList(folders: Record<string, NodeFolder>): NodeList {
  const byKey = new Map<string, AnyNode>();
  for (const [folder, versions] of Object.entries(folders)) {
    for (const node of [versions].flat()) {
      if (node.type !== folder) {
        throw new Error(
          `The node in the folder “${folder}” has the type “${node.type}”. They must be the same.`,
        );
      }
      const key = keyOf(node.type, node.version);
      if (byKey.has(key)) {
        throw new Error(
          `“${folder}” has two nodes with version ${node.version}`,
        );
      }
      byKey.set(key, node);
    }
  }
  return {
    all: [...byKey.values()],
    find: (type, version) => byKey.get(keyOf(type, version)),
  };
}

const keyOf = (type: string, version: number) => `${type}@${version}`;
