import type { WorkflowStep } from "@z8x/core/contracts";
import { describeNodes, type NodeDescription } from "@z8x/core/node-format";
import { nodes } from "@z8x/nodes";

const descriptions = new Map<string, NodeDescription>(
  describeNodes(nodes).map((node) => [`${node.type}@${node.version}`, node]),
);

/** The titles of what the step's node takes and gives. */
export const describe = ({
  type,
  version,
}: Pick<WorkflowStep, "type" | "version">): NodeDescription | undefined =>
  descriptions.get(`${type}@${version}`);
