import type { Loop } from "../contracts/loop";
import { messageOf } from "./message";

/** Does something now and then again and again, never twice at once. */
export function repeat(
  everyMs: number,
  what: string,
  work: () => Promise<void>,
): Loop {
  const stopped = Promise.withResolvers<void>();
  let going = true;
  let failing = false;

  const run = async () => {
    while (going) {
      try {
        await work();
        if (failing) console.log(`Can ${what} again`);
        failing = false;
      } catch (error) {
        // Once, not every second.
        if (!failing) console.error(`Could not ${what}:`, messageOf(error));
        failing = true;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const pause = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, everyMs);
      });
      await Promise.race([pause, stopped.promise]);
      clearTimeout(timer);
    }
  };
  return {
    finished: run(),
    stop() {
      going = false;
      stopped.resolve();
    },
  };
}
