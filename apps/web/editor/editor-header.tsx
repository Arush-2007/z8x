"use client";

import { useStore } from "@xyflow/react";
import { CheckIcon, EllipsisVerticalIcon, Loader2Icon } from "lucide-react";
import Link from "next/link";
import { type KeyboardEvent, useState } from "react";
import { later } from "../components/later";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "../components/ui/breadcrumb";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { SidebarTrigger } from "../components/ui/sidebar";
import { useHint } from "../components/use-hint";
import { useMenu } from "../components/use-menu";
import { useChange } from "../lib/use-change";
import { LONGEST_NAME } from "../workflows/names";
import { renameAction } from "./actions";
import { useEditor } from "./editor-context";
import type { StepNode } from "./lib/draft";
import type { SaveState } from "./lib/saver";
import { useValue } from "./lib/value";
import { usePublish } from "./use-publish";

const PauseMenu = later(() =>
  import("./pause/menu").then((loaded) => loaded.PauseMenu),
);

export function EditorHeader() {
  return (
    <header className="sticky top-0 z-20 flex h-editor-header shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <SidebarTrigger />
      <div className="pointer-events-none absolute left-1/2 max-w-[45%] -translate-x-1/2 max-sm:static max-sm:max-w-none max-sm:min-w-0 max-sm:translate-x-0">
        <div className="pointer-events-auto">
          <Breadcrumb>
            <BreadcrumbList className="flex-nowrap text-chrome">
              <BreadcrumbItem className="max-sm:hidden">
                <BreadcrumbLink asChild>
                  <Link href="/workflows">Workflows</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="max-sm:hidden" />
              <WorkflowName />
            </BreadcrumbList>
          </Breadcrumb>
        </div>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <SaveStateText />
        <PublishButton />
        <MoreActions />
      </div>
    </header>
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
      <BreadcrumbItem className="min-w-0">
        <button
          type="button"
          title="Rename"
          className="truncate transition-colors hover:text-foreground"
          onClick={() => setTyped(name)}
        >
          {name}
        </button>
      </BreadcrumbItem>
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
      className="h-9 w-auto min-w-[100px] px-2 text-chrome"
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
    <span
      role="status"
      className="text-xs text-muted-foreground max-sm:sr-only"
    >
      {SAVE_TEXTS[kind]}
    </span>
  );
}

function PublishButton() {
  const { session, nodeOf } = useEditor();
  const { isPublished, hasChanges } = useValue(session.publication);
  const { isPublishing, publish } = usePublish();
  const hasTrigger = useStore(({ nodes }) =>
    nodes.some(({ data }) => nodeOf(data as StepNode["data"])?.start),
  );
  const isDone = isPublished && !hasChanges;
  const { hint, hintProps } = useHint(
    !isDone &&
      !hasTrigger &&
      "Add a trigger first. Without one, nothing would ever start this workflow.",
    { side: "bottom" },
  );

  return (
    // A disabled button gets no pointer, so the hint belongs to what is around it.
    <span className="relative inline-flex" {...hintProps}>
      <Button
        size="sm"
        onClick={() => publish()}
        disabled={isPublishing || isDone || !hasTrigger}
        className="h-editor-save px-4 text-chrome"
      >
        {isPublishing ? (
          <>
            <Loader2Icon className="size-5 animate-spin" />
            Publishing…
          </>
        ) : isDone ? (
          <>
            <CheckIcon className="size-5" />
            Published
          </>
        ) : (
          <>
            <span
              className="size-2 rounded-full bg-current"
              aria-hidden="true"
            />
            Publish
          </>
        )}
      </Button>
      {hint}
    </span>
  );
}

function MoreActions() {
  const { buttonProps, menuProps } = useMenu(PauseMenu);
  return (
    <div className="relative -mr-2">
      <Button
        {...buttonProps}
        type="button"
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label="More actions"
      >
        <EllipsisVerticalIcon />
      </Button>
      {menuProps && <PauseMenu {...menuProps} />}
    </div>
  );
}
