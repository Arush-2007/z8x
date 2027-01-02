"use client";

import {
  ArrowLeftIcon,
  ChartNoAxesColumnIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  EllipsisIcon,
  MousePointer2Icon,
  PlayIcon,
  TriangleAlertIcon,
} from "lucide-react";
import Link from "next/link";
import { type KeyboardEvent, useState } from "react";
import { later } from "../components/later";
import { LongText } from "../components/long-text";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { SidebarTrigger } from "../components/ui/sidebar";
import { useHint } from "../components/use-hint";
import { useMenu } from "../components/use-menu";
import { dashboardOf } from "../dashboard/address";
import { useChange } from "../lib/use-change";
import { LONGEST_NAME } from "../workflows/names";
import { renameAction } from "./actions";
import { useEditor } from "./editor-context";
import type { SaveState } from "./lib/saver";
import { useValue } from "./lib/value";
import { TestButton } from "./test-button";
import { usePublish } from "./use-publish";

const MoreActionsMenu = later(() =>
  import("./more-actions-menu").then((loaded) => loaded.MoreActionsMenu),
);

export function EditorHeader() {
  return (
    <header className="editor-head">
      <SidebarTrigger className="md:hidden" />
      <div className="head-name">
        <Link href="/workflows" className="head-back">
          <ArrowLeftIcon />
          <span>Workflows</span>
        </Link>
        <ChevronRightIcon className="head-arrow" />
        <WorkflowName />
      </div>
      <Views />
      <div className="head-actions">
        <SaveStateText />
        <PublishButton />
        <TestButton />
        <MoreActions />
      </div>
    </header>
  );
}

/** The other pages about this workflow. */
function Views() {
  const { workflowId } = useEditor();
  return (
    <nav aria-label="Workflow" className="head-views">
      <span aria-current="page">
        <MousePointer2Icon />
        <span>Editor</span>
      </span>
      <Link href={`/executions?workflow=${workflowId}`} title="Run history">
        <PlayIcon />
        <span>Run history</span>
      </Link>
      <Link href={dashboardOf(workflowId)} title="Dashboard">
        <ChartNoAxesColumnIcon />
        <span>Dashboard</span>
      </Link>
    </nav>
  );
}

function WorkflowName() {
  const { session, workflowId } = useEditor();
  const name = useValue(session.name);
  /** Null while nobody renames it. */
  const [typed, setTyped] = useState<string | null>(null);
  const { isPending, run } = useChange();

  if (typed === null) {
    return (
      <h1>
        <LongText label="Name" whole={name}>
          <button
            type="button"
            title="Rename"
            className="text-left"
            onClick={() => setTyped(name)}
          >
            {name}
          </button>
        </LongText>
      </h1>
    );
  }

  const save = () => {
    if (isPending) return;
    const wanted = typed.trim();
    setTyped(null);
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
    else if (event.key === "Escape") setTyped(null);
  };
  return (
    <Input
      aria-label="Workflow name"
      value={typed}
      maxLength={LONGEST_NAME}
      autoFocus
      onFocus={(event) => event.target.select()}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={save}
      onKeyDown={press}
      className="h-9 w-auto min-w-[100px] px-2"
    />
  );
}

const SAVE_TEXTS: Record<SaveState["kind"], string> = {
  saved: "Saved",
  saving: "Saving…",
  retrying: "Not saved, trying again",
  "signed-out": "Not saved",
  refused: "Not saved",
  outdated: "Not saved",
  "not-found": "Not saved",
};

function SaveStateText() {
  const { session } = useEditor();
  const kind = useValue(session.saver.state, (state) => state.kind);
  return (
    <span role="status" className="save-state" data-state={kind}>
      {kind === "saved" ? (
        <CheckIcon />
      ) : kind === "saving" ? (
        <span className="step-ring" />
      ) : (
        <TriangleAlertIcon />
      )}
      <span>{SAVE_TEXTS[kind]}</span>
    </span>
  );
}

function PublishButton() {
  const { session } = useEditor();
  const { isPublished, hasChanges } = useValue(session.publication);
  const { isPublishing, publish, whyNot } = usePublish();
  const isDone = isPublished && !hasChanges && !isPublishing;
  const { hint, hintProps } = useHint(!isDone && whyNot, { side: "bottom" });

  if (isDone) {
    return (
      <span className="is-published">
        <CircleCheckIcon />
        <span>Published</span>
      </span>
    );
  }
  return (
    // A disabled button gets no pointer, so the hint belongs to what is around it.
    <span className="relative inline-flex" {...hintProps}>
      <button
        type="button"
        onClick={() => publish()}
        disabled={isPublishing || whyNot !== null}
        className="main-button"
        data-busy={isPublishing || undefined}
      >
        {isPublishing && <span className="step-ring" />}
        {isPublishing
          ? "Publishing…"
          : isPublished
            ? "Publish changes"
            : "Publish"}
      </button>
      {hint}
    </span>
  );
}

function MoreActions() {
  const { buttonProps, menuProps } = useMenu(MoreActionsMenu);
  return (
    <div className="relative">
      <Button
        {...buttonProps}
        type="button"
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label="More actions"
      >
        <EllipsisIcon />
      </Button>
      {menuProps && <MoreActionsMenu {...menuProps} />}
    </div>
  );
}
