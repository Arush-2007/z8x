"use client";

import type { NodeDescription } from "@z8x/core/node-format";
import { MinusIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import { OverlayCloseButton } from "../components/ui/close-button";
import { Input } from "../components/ui/input";
import { Separator } from "../components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "../components/ui/sheet";
import { cn } from "../lib/utils";
import { ONE_MANUAL_TRIGGER, useCanvasActions } from "./canvas-actions";
import { useEditor } from "./editor-context";
import { StepIcon } from "./step-icon";

/** How many of one node may be added at once. */
const MOST_OF_ONE = 99;

/** The list of nodes. What is picked goes to the tray below the canvas. */
export function NodePicker({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { session, newest } = useEditor();
  const { hasManualTrigger } = useCanvasActions();
  const [search, setSearch] = useState("");
  /** How many of each type. A type that is not picked is missing. */
  const [picked, setPicked] = useState<ReadonlyMap<string, number>>(new Map());
  const searchField = useRef<HTMLInputElement>(null);

  const query = search.trim().toLowerCase();
  const found = [...newest.values()].filter(({ name }) =>
    name.toLowerCase().includes(query),
  );
  const groups = [
    found.filter(({ start }) => start !== null),
    found.filter(({ start }) => start === null),
  ].filter((group) => group.length > 0);
  const total = [...picked.values()].reduce((sum, count) => sum + count, 0);

  const mostOf = ({ start }: NodeDescription) => {
    if (start !== "manual") return MOST_OF_ONE;
    const isStaged = session.staged
      .get()
      .some(({ type }) => newest.get(type)?.start === "manual");
    return isStaged || hasManualTrigger() ? 0 : 1;
  };
  const setCount = (node: NodeDescription, wanted: number) => {
    const most = mostOf(node);
    if (wanted > most && node.start === "manual") {
      toast.error(ONE_MANUAL_TRIGGER, { id: "manual-trigger" });
    }
    const next = new Map(picked);
    const count = Math.min(Math.max(0, wanted), most);
    if (count === 0) next.delete(node.type);
    else next.set(node.type, count);
    setPicked(next);
  };
  const close = () => {
    setPicked(new Map());
    setSearch("");
    onClose();
  };
  const add = () => {
    session.staged.set([
      ...session.staged.get(),
      ...[...picked].flatMap(([type, count]) =>
        Array.from({ length: count }, () => ({
          id: crypto.randomUUID(),
          type,
        })),
      ),
    ]);
    close();
  };

  return (
    <Sheet open={open} onOpenChange={(next) => next || close()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        aria-describedby={undefined}
        // Otherwise the red cross would get the focus.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          searchField.current?.focus();
        }}
        className="top-editor-header h-[calc(100vh-var(--spacing-editor-header)-var(--spacing-editor-bar))] w-full gap-0 p-0 sm:max-w-md"
      >
        <SheetHeader className="border-b">
          <SheetTitle className="sr-only">Add nodes to workflow</SheetTitle>
          <div className="relative">
            <Button
              className="peer w-full"
              disabled={total === 0}
              onClick={add}
            >
              <PlusIcon className="size-4" />
              Selected for workflow
              {total > 0 ? ` (${total})` : ""}
            </Button>
            {/* On the round corner of the button, and moving up with it. */}
            <OverlayCloseButton className="top-[3px] right-[3px] -translate-y-1/2 translate-x-1/2 transition-[translate] duration-200 ease-out peer-hover:-translate-y-[calc(50%_+_2px)] peer-active:-translate-y-1/2" />
          </div>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto">
          {groups.map((group, index) => (
            <div key={group[0]?.start === null ? "actions" : "triggers"}>
              {index > 0 && <Separator />}
              {group.map((node) => (
                <NodeRow
                  key={node.type}
                  node={node}
                  count={picked.get(node.type) ?? 0}
                  most={mostOf(node)}
                  onCount={(count) => setCount(node, count)}
                />
              ))}
            </div>
          ))}
          {groups.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              No nodes found.
            </p>
          )}
        </div>
        <div className="border-t p-4">
          <div className="relative">
            <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchField}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search nodes"
              aria-label="Search nodes"
              className="pl-9"
            />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function NodeRow({
  node,
  count,
  most,
  onCount,
}: {
  node: NodeDescription;
  count: number;
  most: number;
  onCount: (count: number) => void;
}) {
  const isPicked = count > 0;
  return (
    <div
      className={cn(
        "relative flex w-full items-center border-l-2 px-4 py-5 hover:border-l-primary",
        isPicked ? "border-l-primary bg-primary/10" : "border-transparent",
      )}
    >
      {/* It covers the row, so that a click anywhere picks the node. */}
      <button
        type="button"
        aria-pressed={isPicked}
        aria-label={node.name}
        className="absolute inset-0"
        onClick={() => onCount(isPicked ? 0 : 1)}
      />
      <div className="flex w-full items-center gap-6 overflow-hidden">
        <StepIcon node={node} className="size-5" />
        <div className="flex flex-col items-start text-left">
          <span className="text-sm font-medium">{node.name}</span>
          <span className="text-xs text-muted-foreground">
            {node.description}
          </span>
        </div>
        {isPicked && <Stepper count={count} most={most} onCount={onCount} />}
      </div>
    </div>
  );
}

function Stepper({
  count,
  most,
  onCount,
}: {
  count: number;
  most: number;
  onCount: (count: number) => void;
}) {
  /** While somebody types, so that the field can be empty for a moment. */
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <div className="relative ml-auto flex shrink-0 items-center gap-1">
      <Button
        type="button"
        size="icon"
        variant="outline"
        aria-label="Remove one"
        className="size-7"
        onClick={() => onCount(count - 1)}
      >
        <MinusIcon className="size-3.5" />
      </Button>
      <Input
        value={typed ?? String(count)}
        inputMode="numeric"
        aria-label="Count"
        className="h-7 w-10 px-1 text-center"
        onChange={(event) => setTyped(event.target.value.replace(/\D/g, ""))}
        onBlur={() => {
          if (typed) onCount(Number(typed));
          setTyped(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      <Button
        type="button"
        size="icon"
        variant="outline"
        aria-label="Add one"
        className="size-7"
        disabled={count >= most}
        onClick={() => onCount(count + 1)}
      >
        <PlusIcon className="size-3.5" />
      </Button>
    </div>
  );
}
