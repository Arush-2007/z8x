"use client";

import { useStore } from "@xyflow/react";
import { CornerDownLeftIcon, SearchIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import type { StepNode } from "./lib/draft";
import { findSteps } from "./lib/find-steps";
import { kindOf } from "./lib/kind";
import { shownName } from "./lib/shown-name";
import { useValue } from "./lib/value";
import { StepIcon } from "./step-icon";
import { useEscape } from "./use-escape";

/** Finds a step of this workflow by its name or by what it does. */
export function FindStep({ onClose }: { onClose: () => void }) {
  const { nodeOf, session } = useEditor();
  const boxes = useValue(session.history, ({ present }) => present.boxes);
  const { select } = useCanvasActions();
  const [search, setSearch] = useState("");
  const [marked, setMarked] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    opener.current = document.activeElement;
    field.current?.focus();
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the row is another one then
  useEffect(() => {
    row.current?.scrollIntoView({ block: "nearest" });
  }, [marked]);

  // Only what is searched, so that dragging a step draws nothing here.
  const steps = useStore(
    ({ nodes }) => nodes as StepNode[],
    (a, b) =>
      a.length === b.length &&
      a.every((node, index) => node.data === b[index]?.data),
  );
  const found = findSteps(
    steps.map(({ id, data }) => {
      const node = nodeOf(data);
      const does = node ? kindOf(node, data.settings) : data.type;
      const box = boxes?.find(({ steps }) => steps.includes(id));
      const kind = box ? `${does} · ${box.name}` : does;
      return { id, data, name: shownName(data.name), kind };
    }),
    search,
  );

  const cancel = () => {
    onClose();
    if (opener.current instanceof HTMLElement) opener.current.focus();
  };
  useEscape(cancel);
  const choose = (id: string) => {
    onClose();
    select(id);
    // The arrow keys and Enter go on from there.
    document
      .querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)
      ?.focus({ preventScroll: true });
  };
  const write = (text: string) => {
    setSearch(text);
    setMarked(0);
  };
  const press = (event: KeyboardEvent) => {
    const { key, ctrlKey, metaKey } = event;
    const chosen = found[marked];
    if (key === "ArrowDown") {
      setMarked(Math.min(marked + 1, Math.max(0, found.length - 1)));
    } else if (key === "ArrowUp") setMarked(Math.max(marked - 1, 0));
    else if (key === "Enter" && chosen) choose(chosen.id);
    // The browser would look for a text on the page.
    else if ((ctrlKey || metaKey) && key.toLowerCase() === "f") {
      field.current?.select();
    } else return;
    event.preventDefault();
  };

  return (
    <section
      role="dialog"
      data-state="open"
      aria-label="Find a step"
      className="floating-bar find-step"
    >
      <div className="step-list-search">
        <SearchIcon />
        <input
          ref={field}
          role="combobox"
          aria-expanded
          aria-controls="found-steps"
          aria-activedescendant={found[marked] && `found-${marked}`}
          aria-label="Find a step"
          placeholder="Find a step"
          value={search}
          onChange={(event) => write(event.target.value)}
          onKeyDown={press}
        />
        <button
          type="button"
          className="bar-button"
          aria-label="Close"
          onClick={cancel}
        >
          <XIcon />
        </button>
      </div>
      <div
        id="found-steps"
        role="listbox"
        tabIndex={-1}
        aria-label="Steps"
        className="found-steps themed-scrollbar"
      >
        {found.map(({ id, data, name, kind }, index) => (
          <button
            key={id}
            ref={index === marked ? row : undefined}
            id={`found-${index}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={index === marked}
            data-colour={nodeOf(data)?.iconColour}
            onPointerMove={() => setMarked(index)}
            onClick={() => choose(id)}
          >
            <StepIcon node={data} className="step-icon" />
            <span>
              <strong>{name}</strong>
              <small>{kind}</small>
            </span>
            {index === marked && <CornerDownLeftIcon />}
          </button>
        ))}
      </div>
      {found.length === 0 ? (
        <div className="step-list-none">
          <p>No steps found</p>
          <button
            type="button"
            onClick={() => {
              write("");
              field.current?.focus();
            }}
          >
            Clear search
          </button>
        </div>
      ) : (
        <p className="find-keys">
          <span>↑ ↓ Move</span>
          <span>Enter Go to the step</span>
        </p>
      )}
    </section>
  );
}
