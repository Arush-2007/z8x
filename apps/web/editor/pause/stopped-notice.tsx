"use client";

import type { KeptEvents } from "@z8x/adapters/postgres";
import Link from "next/link";
import { EventButtons } from "../../runs/events/event-buttons";
import { eventsNotice } from "../../runs/events/texts";
import { addressOf } from "../../runs/run-address";
import { useEditor } from "../editor-context";
import { useValue } from "../lib/value";
import { NoticeBox } from "../notice-box";
import { pauseNotice } from "./texts";

/** Why the workflow is stopped, or which events arrived while it was. */
export function StoppedNotice() {
  const { session } = useEditor();
  const pause = useValue(session.pause);
  const { isPublished } = useValue(session.publication);
  const events = useValue(session.events);
  const stopped = isPublished ? pauseNotice(pause) : null;
  if (stopped) {
    return (
      <NoticeBox
        {...stopped}
        action={events && <SeeEvents events={events} />}
      />
    );
  }
  if (!events) return null;
  return (
    <NoticeBox
      {...eventsNotice(events)}
      action={
        <div className="flex shrink-0 flex-col items-start gap-1">
          <EventButtons
            workflowId={session.workflowId}
            count={events.count}
            canRun={events.lost < events.count}
            onDone={(left) => session.events.set(left)}
          />
          <SeeEvents events={events} />
        </div>
      }
    />
  );
}

/** Each of them has a page that shows what is in it. */
const SeeEvents = ({
  events: { workflowId, count },
}: {
  events: KeptEvents;
}) => (
  <Link
    href={addressOf({ status: "kept", workflowId })}
    prefetch={false}
    className="shrink-0 text-xs text-primary hover:underline"
  >
    Look at {count === 1 ? "1 kept event" : `${count} kept events`}
  </Link>
);
