"use client";

import type { NodeDescription } from "@z8x/core/node-format";
import { ArrowLeftIcon, ChevronRightIcon, SearchIcon } from "lucide-react";
import {
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { NewStep } from "./canvas-actions";
import { PICKED_STEP } from "./dropped-step";
import { useEditor } from "./editor-context";
import { actionsOf, inListOrder } from "./lib/kind";
import { StepIcon } from "./step-icon";

/**
 * All steps, with a field to search them. A node that does several things opens
 * its own list. Searching finds those too.
 */
export function StepList({
  children,
  withStarts,
  whyNot,
  onPick,
  onDragEnd,
}: {
  /** Below the field for searching. */
  children?: ReactNode;
  /** Also shows what starts a workflow. */
  withStarts?: boolean;
  /** Why a node cannot be added now, or null. */
  whyNot?: (node: NodeDescription) => string | null;
  onPick: (step: NewStep) => void;
  /** Without it, nothing can be dragged out of the list. */
  onDragEnd?: (event: DragEvent) => void;
}) {
  const { newest } = useEditor();
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState<NodeDescription | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => field.current?.focus(), []);

  const query = search.trim().toLowerCase();
  const isFound = (text: string) => text.toLowerCase().includes(query);
  const nodes = inListOrder(newest.values());
  const starts = nodes.filter(({ start, name }) => start && isFound(name));
  const works: Entry[] = nodes
    .filter(({ start }) => !start)
    .flatMap((node): Entry[] => {
      const actions = actionEntries(node);
      if (isFound(node.name) || query === "") return [{ node }];
      return actions.filter(({ action }) => action && isFound(action.name));
    });
  const drag = onDragEnd && {
    onDragEnd,
    draggable: true,
  };
  const row = (entry: Entry) => (
    <Row
      key={`${entry.node.type} ${entry.action?.id}`}
      entry={entry}
      whyNot={whyNot?.(entry.node) ?? null}
      onPick={onPick}
      onOpen={() => setOpened(entry.node)}
      drag={drag}
    />
  );
  const press = (event: KeyboardEvent) => {
    const rows = [
      ...(list.current?.querySelectorAll<HTMLButtonElement>(
        "button:not([aria-disabled=true])",
      ) ?? []),
    ];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") rows[at + 1]?.focus();
    else if (event.key === "ArrowUp") (rows[at - 1] ?? field.current)?.focus();
    else if (event.key === "Enter" && at === -1) rows[0]?.click();
    else return;
    event.preventDefault();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys move through what is inside
    <div className="step-list" onKeyDown={press}>
      {opened ? (
        <button
          type="button"
          className="step-list-back"
          onClick={() => setOpened(null)}
        >
          <ArrowLeftIcon /> {opened.name}
        </button>
      ) : (
        <div className="step-list-search">
          <SearchIcon />
          <input
            ref={field}
            value={search}
            placeholder="Search steps"
            aria-label="Search steps"
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      )}
      <div
        ref={list}
        className="step-list-groups themed-scrollbar nowheel"
        data-columns={
          withStarts && !opened && starts.length > 0 && works.length > 0 ? 2 : 1
        }
      >
        {opened ? (
          <section aria-label={opened.name}>
            {actionEntries(opened).map(row)}
          </section>
        ) : (
          <>
            {withStarts && starts.length > 0 && (
              <section aria-label="Starts a workflow">
                <h3>Starts a workflow</h3>
                {starts.map((node) => row({ node }))}
              </section>
            )}
            {works.length > 0 && (
              <section aria-label="Does the work">
                {withStarts && <h3>Does the work</h3>}
                {works.map(row)}
              </section>
            )}
            {works.length === 0 && (!withStarts || starts.length === 0) && (
              <div className="step-list-none">
                <p>No steps found</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    field.current?.focus();
                  }}
                >
                  Clear search
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {children}
    </div>
  );
}

interface Entry {
  node: NodeDescription;
  action?: { id: string; name: string; setting: string };
}

function actionEntries(node: NodeDescription): Entry[] {
  const actions = actionsOf(node);
  return (actions?.names ?? []).map(([id, name]) => ({
    node,
    action: { id, name, setting: actions?.setting ?? "" },
  }));
}

function Row({
  entry: { node, action },
  whyNot,
  onPick,
  onOpen,
  drag,
}: {
  entry: Entry;
  whyNot: string | null;
  onPick: (step: NewStep) => void;
  onOpen: () => void;
  drag:
    | { draggable: boolean; onDragEnd: (event: DragEvent) => void }
    | undefined;
}) {
  const opens = !action && actionsOf(node) !== null;
  const step: NewStep = {
    type: node.type,
    settings: action ? { [action.setting]: action.id } : {},
  };
  return (
    <button
      type="button"
      className="step-list-row"
      data-colour={node.iconColour}
      title={whyNot ?? node.description}
      aria-disabled={whyNot ? true : undefined}
      onClick={() => {
        if (whyNot) return;
        if (opens) onOpen();
        else onPick(step);
      }}
      {...(opens || whyNot ? undefined : drag)}
      onDragStart={(event) => {
        event.dataTransfer.setData(PICKED_STEP, JSON.stringify(step));
        event.dataTransfer.effectAllowed = "move";
      }}
    >
      <StepIcon node={node} className="step-icon" />
      <span>
        {action ? action.name : node.name}
        {whyNot && <small>{whyNot}</small>}
      </span>
      {opens && <ChevronRightIcon />}
    </button>
  );
}
