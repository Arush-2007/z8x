import type { NodeList } from "../node-format/node-list";
import type { Adapters } from "./adapters";

export interface LoopContext {
  adapters: Adapters;
  nodes: NodeList;
  /** Different for every start of the worker. */
  workerId: string;
}

export interface Loop {
  /** Settles when the loop has ended. Rejects if it broke, and the worker exits. */
  finished: Promise<void>;
  /** Takes no new work, hands over what it holds, then settles `finished`. */
  stop(): void;
}
