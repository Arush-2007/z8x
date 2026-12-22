import type { JsonObject } from "../contracts/json";
import type { NodeError } from "./errors";

/** One item a node returns. Made with `item.output` or `merge`, never by hand. */
export interface OutputItem<Output = JsonObject> {
  data: Output;
  /** The places, in the list the node received, of the items this came from. */
  from: readonly number[];
  branch: string | null;
}

/** One item that failed. The other items continue. */
export interface FailedItem {
  error: NodeError;
  from: readonly number[];
}

/** One item a node receives. */
export interface InputItem<Input, Output> {
  /** The node's settings, with every reference filled in for this item. */
  input: Input;
  /** The same each time this item is tried. Send it to apps that ignore repeats. */
  key: string;
  /**
   * Makes one item of the result. The engine then knows which item it came from,
   * so a node may leave items out, reorder them or call this more than once.
   */
  output(data: Output, options?: { branch?: string }): OutputItem<Output>;
  fail(error: NodeError): FailedItem;
}

/** Prepares the items a node receives. For the engine and for node tests. */
export function inputItems<Input, Output>(
  items: readonly { input: Input; key: string }[],
): InputItem<Input, Output>[] {
  return items.map(({ input, key }, index) => ({
    input,
    key,
    output: (data, options) => ({
      data,
      from: [index],
      branch: options?.branch ?? null,
    }),
    fail: (error) => ({ error, from: [index] }),
  }));
}

/** Makes one item out of several. Only for a node with `items: "merged"`. */
export function merge<Output>(
  items: readonly InputItem<unknown, Output>[],
  data: Output,
): OutputItem<Output> {
  return {
    data,
    from: items.flatMap((item) => item.output(data).from),
    branch: null,
  };
}
