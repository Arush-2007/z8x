import type { Loop, LoopContext } from "../contracts/loop";

/** Takes runs from the queue and runs their steps. Empty until the engine is built. */
export function startRunLoop(_context: LoopContext): Loop {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { finished: promise, stop: resolve };
}
