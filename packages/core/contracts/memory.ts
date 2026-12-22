export interface MemoryScope {
  workspaceId: string;
  workflowId: string;
  stepId: string;
}

/**
 * Which keys a workflow has already seen. It only reads: a node returns the keys
 * to remember, and the engine saves them together with the node's result.
 */
export interface Memory {
  /** Returns the ones among `keys` that were seen before. */
  seen(scope: MemoryScope, keys: string[]): Promise<Set<string>>;
}
