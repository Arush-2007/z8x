"use client";

import { later } from "../components/later";
import { Button } from "../components/ui/button";
import { useEditor } from "./editor-context";
import type { SaveState } from "./lib/saver";
import { useValue } from "./lib/value";
import { NoticeBox, type NoticeText } from "./notice-box";

const StoppedNotice = later(() =>
  import("./pause/stopped-notice").then((loaded) => loaded.StoppedNotice),
);

/** What the person has to know before anything else, one thing at a time. */
export function Notice() {
  const { session } = useEditor();
  const state = useValue(session.saver.state);
  const { pausedAt, planEnd } = useValue(session.pause);
  const events = useValue(session.events);
  const notice = saveNotice(state);
  if (notice) return <NoticeBox {...notice} />;
  return pausedAt || planEnd || events ? <StoppedNotice /> : null;
}

function saveNotice(state: SaveState): NoticeText | null {
  switch (state.kind) {
    case "outdated":
      return {
        title: "This workflow was changed somewhere else",
        text: "It was saved in another tab or by somebody else, so your changes are not saved any more. Loading the newer version gives up your last changes.",
        action: (
          <Button size="sm" onClick={() => window.location.reload()}>
            Load the newer version
          </Button>
        ),
      };
    case "not-found":
      return {
        title: "This workflow was deleted",
        text: "Your changes cannot be saved any more.",
        action: (
          <Button size="sm" asChild>
            <a href="/workflows">Back to workflows</a>
          </Button>
        ),
      };
    case "signed-out":
      return {
        title: "You are signed out",
        text: "Sign in again in a new tab. Your changes are saved when you come back to this one.",
        action: (
          <Button size="sm" asChild>
            <a href="/login" target="_blank" rel="noreferrer">
              Sign in
            </a>
          </Button>
        ),
      };
    case "refused":
      return { title: "Your changes are not saved", text: state.message };
    default:
      return null;
  }
}
