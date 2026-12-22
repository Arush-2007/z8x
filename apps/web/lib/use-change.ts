import { unstable_rethrow } from "next/navigation";
import { useTransition } from "react";
import { toast } from "../components/toast";
import type { Outcome } from "../workflows/actions";

/**
 * Runs a server action. Shows what went wrong, and calls `onDone` only when
 * nothing did.
 */
export function useChange() {
  const [isPending, startTransition] = useTransition();
  const run = <Made extends object>(
    change: () => Promise<Outcome<Made>>,
    onDone: (made: Made) => void,
  ) =>
    startTransition(async () => {
      try {
        const outcome = await change();
        if ("problem" in outcome) toast.error(outcome.problem);
        else onDone(outcome);
      } catch (error) {
        // Next.js throws to send the person to the login page.
        unstable_rethrow(error);
        toast.error("That did not work. Check your connection and try again.");
      }
    });
  return { isPending, run };
}
