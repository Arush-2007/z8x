"use client";

import { later } from "../components/later";
import { useEditor } from "./editor-context";
import type { SaveState } from "./lib/saver";
import { useValue } from "./lib/value";

const SaveNotice = later(() =>
  import("./save-notice").then((loaded) => loaded.SaveNotice),
);
const StoppedNotice = later(() =>
  import("./pause/stopped-notice").then((loaded) => loaded.StoppedNotice),
);

const RunNotice = later(() =>
  import("./run-notice").then((loaded) => loaded.RunNotice),
);

/**
 * What the person has to know before anything else, and below it how a run is
 * doing. While nothing can be saved, only that counts.
 */
export function Notice() {
  const { session, shownRun } = useEditor();
  const run = useValue(shownRun);
  const state = useValue(session.saver.state);
  const { pausedAt, planEnd } = useValue(session.pause);
  const events = useValue(session.events);
  if (STOPPED.includes(state.kind)) return <SaveNotice state={state} />;
  return (
    <>
      {(pausedAt || planEnd || events) && <StoppedNotice />}
      {run && <RunNotice run={run} />}
    </>
  );
}

/** The states of saving that go away only when the person does something. */
const STOPPED: SaveState["kind"][] = [
  "outdated",
  "not-found",
  "signed-out",
  "refused",
];
