import type { KeptEvents } from "@z8x/adapters/postgres";
import Link from "next/link";
import { Card, CardDescription, CardTitle } from "../../components/ui/card";
import { addressOf } from "../run-address";
import { EventButtons } from "./event-buttons";
import { eventsNotice } from "./texts";

/** More would push the list of runs off the screen. */
const SHOWN = 3;

/** The workflows with events that wait for somebody to run or discard them. */
export function KeptEventsList({ kept }: { kept: KeptEvents[] }) {
  if (kept.length === 0) return null;
  const others = kept.length - SHOWN;
  return (
    <ul aria-label="Kept events" className="space-y-3">
      {kept.slice(0, SHOWN).map((events) => {
        const { workflowId, workflowName, count, lost, stopped } = events;
        const { title, text } = eventsNotice(events);
        return (
          <li key={workflowId}>
            <Card className="flex-row flex-wrap items-center gap-4 rounded-2xl border-primary p-4 shadow-sm">
              <div className="min-w-0 flex-1 basis-72">
                <CardTitle className="text-sm font-medium">
                  {workflowName}: {title}
                </CardTitle>
                <CardDescription className="mt-1 text-xs">
                  {text}{" "}
                  <Link
                    href={addressOf({ status: "kept", workflowId })}
                    prefetch={false}
                    scroll={false}
                    className="text-primary hover:underline"
                  >
                    Look at {count === 1 ? "it" : "them"}
                  </Link>
                </CardDescription>
              </div>
              <EventButtons
                workflowId={workflowId}
                count={count}
                canRun={!stopped && lost < count}
              />
            </Card>
          </li>
        );
      })}
      {others > 0 && (
        <li className="text-xs text-muted-foreground">
          {others === 1
            ? "1 more workflow has"
            : `${others} more workflows have`}{" "}
          kept events. Choose a workflow below to see its own.
        </li>
      )}
    </ul>
  );
}
