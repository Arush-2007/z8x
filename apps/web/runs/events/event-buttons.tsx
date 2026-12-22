"use client";

import type { KeptEvents } from "@z8x/adapters/postgres";
import { PlayIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { later } from "../../components/later";
import { toast } from "../../components/toast";
import { Button } from "../../components/ui/button";
import { useChange } from "../../lib/use-change";
import { discardEventsAction, runEventsAction } from "./actions";

const DiscardDialog = later(() =>
  import("./discard-dialog").then((loaded) => loaded.DiscardDialog),
);

/** Runs or discards the kept events of a workflow, or only one of them. */
export function EventButtons({
  workflowId,
  runId = null,
  count,
  canRun,
  onDone,
}: {
  workflowId: string;
  runId?: string | null;
  count: number;
  /** False while the workflow is stopped, or if nothing could run them. */
  canRun: boolean;
  onDone?: (left: KeptEvents | null) => void;
}) {
  const { isPending, run } = useChange();
  const [isAsking, setIsAsking] = useState(false);
  const act = (action: typeof runEventsAction) =>
    run(
      () => action(workflowId, runId),
      ({ message, left }) => {
        toast.info(message);
        setIsAsking(false);
        onDone?.(left);
      },
    );
  const them = count === 1 ? "it" : "them";
  return (
    <div className="flex shrink-0 flex-wrap gap-2">
      {canRun && (
        <Button
          size="sm"
          disabled={isPending}
          onClick={() => act(runEventsAction)}
        >
          <PlayIcon className="size-4" />
          Run {them}
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        disabled={isPending}
        onPointerEnter={DiscardDialog.preload}
        onClick={() => setIsAsking(true)}
      >
        <Trash2Icon className="size-4" />
        Discard {them}
      </Button>
      {isAsking && (
        <DiscardDialog
          count={count}
          isBusy={isPending}
          onClose={() => setIsAsking(false)}
          onFailed={() => setIsAsking(false)}
          onConfirm={() => act(discardEventsAction)}
        />
      )}
    </div>
  );
}
