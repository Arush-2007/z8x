"use client";

import type { ReactNode } from "react";
import { Button } from "../components/ui/button";
import { useEditor } from "./editor-context";
import type { SaveState } from "./lib/saver";
import { useValue } from "./lib/value";
import { pauseNotice } from "./pause/texts";

/** What the person has to know before anything else, one thing at a time. */
export function Notice() {
  const { session } = useEditor();
  const state = useValue(session.saver.state);
  const pause = useValue(session.pause);
  const { isPublished } = useValue(session.publication);
  const notice: NoticeText | null =
    saveNotice(state) ?? (isPublished ? pauseNotice(pause) : null);
  if (!notice) return null;
  return (
    <div
      role="status"
      className="flex max-w-xl items-center gap-4 rounded-xl border-2 border-primary bg-card px-4 py-2.5 text-sm shadow-sm"
    >
      <div>
        <p className="font-medium">{notice.title}</p>
        <p className="text-xs text-muted-foreground">{notice.text}</p>
      </div>
      {notice.action}
    </div>
  );
}

interface NoticeText {
  title: string;
  text: string;
  action?: ReactNode;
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
