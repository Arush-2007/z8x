"use client";

import {
  CircleStopIcon,
  Loader2Icon,
  PauseIcon,
  PlayIcon,
  TagIcon,
} from "lucide-react";
import { useState } from "react";
import { later } from "../components/later";
import { toast } from "../components/toast";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { AnchoredMenu } from "../components/ui/anchored-menu";
import { Button } from "../components/ui/button";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "../components/ui/dropdown-menu";
import type { MenuProps } from "../components/use-menu";
import { useChange } from "../lib/use-change";
import { useEditor } from "./editor-context";
import { useValue } from "./lib/value";
import { cancelRunsAction } from "./pause/actions";
import { cancelledText, PAUSE_TEXTS } from "./pause/texts";
import { usePausing } from "./pause/use-pausing";
import { usePublish } from "./use-publish";

const NameRunsDialog = later(() =>
  import("./naming/dialog").then((loaded) => loaded.NameRunsDialog),
);

type Question =
  | "name-runs"
  | "cancel-runs"
  /** Before anything else, or a correction that is not published is forgotten. */
  | "publish";

/** Everything behind the three dots, with the questions it asks first. */
export function MoreActionsMenu(props: MenuProps) {
  const { session } = useEditor();
  const { workflowId } = session;
  const { pausedAt } = useValue(session.pause);
  const { isPublished, hasChanges } = useValue(session.publication);
  const [question, setQuestion] = useState<Question | null>(null);
  const { isPending, run } = useChange();
  const { isPublishing, publish, whyNot } = usePublish();
  const pausing = usePausing({
    workflowId,
    hasChanges,
    onChanged: (changed) => session.showPause(changed),
  });
  const isBusy = isPending || isPublishing || pausing.isPending;
  const close = () => setQuestion(null);
  const resume = () => {
    close();
    pausing.askToResume();
  };

  const cancelHeld = () =>
    run(
      () => cancelRunsAction(workflowId),
      (cancelled) => {
        toast.success(cancelledText(cancelled));
        close();
      },
    );

  return (
    <>
      <AnchoredMenu {...props} label="More actions" align="end">
        <DropdownMenuItem
          onPointerEnter={NameRunsDialog.preload}
          onFocus={NameRunsDialog.preload}
          onClick={() => setQuestion("name-runs")}
        >
          <TagIcon />
          Name each run
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {pausedAt ? (
          <>
            <DropdownMenuItem
              onClick={() =>
                isPublished && hasChanges ? setQuestion("publish") : resume()
              }
            >
              <PlayIcon />
              Resume
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setQuestion("cancel-runs")}>
              <CircleStopIcon />
              Cancel waiting runs
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem
            disabled={!isPublished}
            onClick={() => pausing.askToPause()}
          >
            <PauseIcon />
            Pause
          </DropdownMenuItem>
        )}
        {!pausedAt && !isPublished && (
          <p className="max-w-52 px-2 pb-1.5 text-xs text-muted-foreground">
            {PAUSE_TEXTS.notPublished}
          </p>
        )}
      </AnchoredMenu>

      {question === "name-runs" && (
        <NameRunsDialog onClose={close} onFailed={close} />
      )}

      {pausing.question}

      <AlertDialog
        open={question === "cancel-runs"}
        onOpenChange={(open) => !open && close()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel the waiting runs?</AlertDialogTitle>
            <AlertDialogDescription>
              {PAUSE_TEXTS.cancelling} The workflow stays paused.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBusy}>Keep them</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={isBusy}
              onClick={cancelHeld}
            >
              {isBusy ? (
                <Loader2Icon className="animate-spin" />
              ) : (
                <CircleStopIcon />
              )}
              Cancel runs
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={question === "publish"}
        onOpenChange={(open) => !open && close()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publish your changes first?</AlertDialogTitle>
            <AlertDialogDescription>
              {PAUSE_TEXTS.changesNotPublished}
              {whyNot && ` They cannot be published yet. ${whyNot}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBusy}>Cancel</AlertDialogCancel>
            <Button variant="outline" disabled={isBusy} onClick={resume}>
              Resume without them
            </Button>
            <Button
              disabled={isBusy || whyNot !== null}
              onClick={() => publish({ onPublished: resume, onRefused: close })}
            >
              {isBusy ? <Loader2Icon className="animate-spin" /> : <PlayIcon />}
              Publish and resume
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
