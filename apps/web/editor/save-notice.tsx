"use client";

import type { SaveState } from "./lib/saver";
import { NoticeBox, type NoticeText } from "./notice-box";

/** Why nothing is saved any more, and what the person can do. */
export function SaveNotice({ state }: { state: SaveState }) {
  const notice = textOf(state);
  return (
    notice && (
      <NoticeBox
        look={state.kind === "signed-out" ? "locked" : "warning"}
        {...notice}
      />
    )
  );
}

function textOf(state: SaveState): NoticeText | null {
  switch (state.kind) {
    case "outdated":
      return {
        title: "This workflow was changed somewhere else",
        text: "It was saved in another tab or by somebody else, so your changes are not saved any more. Loading the newer version gives up your last changes.",
        action: (
          <button
            type="button"
            className="main-button"
            onClick={() => window.location.reload()}
          >
            Load the newer version
          </button>
        ),
      };
    case "not-found":
      return {
        title: "This workflow was deleted",
        text: "Your changes cannot be saved any more.",
        action: (
          <a className="main-button" href="/workflows">
            Back to workflows
          </a>
        ),
      };
    case "signed-out":
      return {
        title: "You are signed out",
        text: "Sign in again in a new tab. Your changes are saved when you come back to this one.",
        action: (
          <a
            className="main-button"
            href="/login"
            target="_blank"
            rel="noreferrer"
          >
            Sign in
          </a>
        ),
      };
    case "refused":
      return { title: "Your changes are not saved", text: state.message };
    default:
      return null;
  }
}
