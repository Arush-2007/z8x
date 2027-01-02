"use client";

import { type KeyboardEvent, useState } from "react";
import { useChange } from "../lib/use-change";
import { LONGEST_NAME } from "../workflows/names";
import { renameAction } from "./actions";
import { useEditor } from "./editor-context";

/** Where the workflow gets another name. */
export function NameField({ onClose }: { onClose: () => void }) {
  const { session, workflowId } = useEditor();
  const name = session.name.get();
  const [typed, setTyped] = useState(name);
  const { isPending, run } = useChange();

  const save = () => {
    if (isPending) return;
    const wanted = typed.trim();
    onClose();
    if (!wanted || wanted === name) return;
    // Shown at once, and put back if it fails.
    session.name.set(wanted);
    run(
      async () => {
        const outcome = await renameAction(workflowId, wanted).catch(
          (error) => {
            session.name.set(name);
            throw error;
          },
        );
        if ("problem" in outcome) session.name.set(name);
        return outcome;
      },
      () => {},
    );
  };
  const press = (event: KeyboardEvent) => {
    if (event.key === "Enter") save();
    else if (event.key === "Escape") onClose();
  };
  return (
    <input
      aria-label="Workflow name"
      value={typed}
      maxLength={LONGEST_NAME}
      // biome-ignore lint/a11y/noAutofocus: the person has just asked to write here
      autoFocus
      onFocus={(event) => event.target.select()}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={save}
      onKeyDown={press}
    />
  );
}
