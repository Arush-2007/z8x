import type { Loop, LoopContext } from "../contracts/loop";

/** Starts scheduled runs and checks. Empty until the triggers are built. */
export function startTriggerLoop(_context: LoopContext): Loop {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { finished: promise, stop: resolve };
}
