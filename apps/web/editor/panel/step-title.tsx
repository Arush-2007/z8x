"use client";

import { cleanStepName } from "@z8x/core/references";
import { useEffect, useRef, useState } from "react";
import { DialogTitle } from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";

const TITLE_INPUT = "step-title-input";

export const isTitleInput = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && target.dataset.slot === TITLE_INPUT;

/**
 * The step's name, as the title of the panel. Clicking it renames the step.
 * References hold the step's id, so a new name changes nothing else.
 */
export function StepTitle({
  name,
  usedNames,
  onRename,
  problem,
  onProblem: setProblem,
}: {
  name: string;
  usedNames: string[];
  onRename: (name: string) => void;
  /** Why the typed name was refused. While there is one, nothing is saved. */
  problem: string | null;
  onProblem: (problem: string | null) => void;
}) {
  // Null while nobody is renaming. It starts empty, so there is nothing to clear.
  const [typed, setTyped] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isEditing = typed !== null;

  useEffect(() => {
    if (isEditing) inputRef.current?.focus();
  }, [isEditing]);

  const stop = () => {
    setTyped(null);
    setProblem(null);
  };
  const finish = () => {
    const wanted = (typed ?? "").trim();
    if (wanted === "") return stop();
    const cleaned = cleanStepName(wanted);
    if (cleaned === "") {
      return setProblem(
        "A name can have the letters A to Z, digits and _. Other letters cannot be used.",
      );
    }
    if (cleaned !== name) {
      if (usedNames.includes(cleaned)) {
        return setProblem("You can't name two nodes the same");
      }
      onRename(cleaned);
    }
    stop();
  };

  if (!isEditing) {
    return (
      <DialogTitle asChild>
        <button
          type="button"
          onClick={() => setTyped("")}
          title="Click to rename"
          className="mx-auto cursor-pointer rounded px-1.5 py-0.5 hover:bg-muted/60"
        >
          {name}
        </button>
      </DialogTitle>
    );
  }
  return (
    <>
      <DialogTitle className="sr-only">{name}</DialogTitle>
      <Input
        ref={inputRef}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setProblem(null);
        }}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            finish();
          } else if (event.key === "Escape") {
            event.preventDefault();
            stop();
          }
        }}
        className="mx-auto h-8 w-auto min-w-[8rem] max-w-full text-center font-semibold text-lg"
        data-slot={TITLE_INPUT}
        aria-label="Node name"
        aria-invalid={problem !== null}
        placeholder={name}
      />
      {problem ? (
        <p role="alert" className="text-destructive text-sm">
          {problem}
        </p>
      ) : null}
    </>
  );
}
