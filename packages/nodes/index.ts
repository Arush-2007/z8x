import { nodeList } from "@z8x/core/node-format";
import { folders } from "./folders.generated";

/** Every node. `scripts/list-nodes.mjs` finds the folders. */
export const nodes = nodeList(folders);
