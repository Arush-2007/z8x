export interface MemoryScope {
  workspaceId: string;
  workflowId: string;
  stepId: string;
  /** The run that asks. */
  runId: string;
}

/**
 * Which keys a workflow has already seen. It only reads: a node returns the keys
 * to remember, and the engine saves them together with the node's result.
 */
export interface Memory {
  /**
   * Returns the ones among `keys` that were seen before. What this run saw itself
   * does not count, nor what a run saw that this one repeats: a person started it
   * again because it had not finished.
   */
  seen(scope: MemoryScope, keys: string[]): Promise<Set<string>>;
}
