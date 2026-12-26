"use client";

import type { ResumeChoice, ResumePlan } from "@z8x/adapters/postgres";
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
import {
  cancelRunsAction,
  pauseAction,
  planResumeAction,
  resumeAction,
} from "./pause/actions";
import { PauseDialog, type Waiting } from "./pause/pause-dialog";
import { ResumeDialog } from "./pause/resume-dialog";
import { cancelledText, PAUSE_TEXTS, runs } from "./pause/texts";
import { usePublish } from "./use-publish";

const NameRunsDialog = later(() =>
  import("./naming/dialog").then((loaded) => loaded.NameRunsDialog),
);

type Question =
  | { kind: "name-runs" }
  | { kind: "pause" }
  | { kind: "cancel-runs" }
  /** Before anything else, or a correction that is not published is forgotten. */
  | { kind: "publish" }
  | { kind: "resume"; plan: ResumePlan; isChanged: boolean };

/** Everything behind the three dots, with the questions it asks first. */
export function MoreActionsMenu(props: MenuProps) {
  const { session } = useEditor();
  const { workflowId } = session;
  const { pausedAt } = useValue(session.pause);
  const { isPublished, hasChanges } = useValue(session.publication);
  const [question, setQuestion] = useState<Question | null>(null);
  const { isPending, run } = useChange();
  const { isPublishing, publish, whyNot } = usePublish();
  const isBusy = isPending || isPublishing;
  const close = () => setQuestion(null);

  const pause = (waiting: Waiting) =>
    run(
      () => pauseAction(workflowId, waiting),
      ({ cancelled, ...changed }) => {
        session.showPause(changed);
        toast.success(
          [
            "Workflow paused.",
            ...(cancelled ? [cancelledText(cancelled)] : []),
          ].join(" "),
        );
        close();
      },
    );

  const cancelHeld = () =>
    run(
      () => cancelRunsAction(workflowId),
      (cancelled) => {
        toast.success(cancelledText(cancelled));
        close();
      },
    );

  const resumeWith = async (choice: ResumeChoice) => {
    const answer = await resumeAction(workflowId, choice);
    if ("problem" in answer) return answer;
    if (answer.result === "changed") {
      setQuestion({ kind: "resume", plan: answer.plan, isChanged: true });
      return {};
    }
    session.showPause(answer);
    if (answer.result === "not-paused") {
      toast.info("Somebody else has already resumed this workflow.");
    } else {
      const { continued, cancelled } = answer;
      toast.success(
        [
          "Workflow resumed.",
          ...(continued > 0
            ? [`${runs(continued)} ${continued === 1 ? "goes" : "go"} on.`]
            : []),
          ...(cancelled > 0 ? [`${runs(cancelled)} cancelled.`] : []),
        ].join(" "),
      );
    }
    close();
    return {};
  };

  /** Resumes at once if there is nothing to decide. */
  const askAboutRuns = () =>
    run(
      async () => {
        const { plan } = await planResumeAction(workflowId);
        if (plan && (plan.held > 0 || plan.busy > 0)) {
          setQuestion({ kind: "resume", plan, isChanged: false });
          return {};
        }
        return resumeWith({
          seen: plan?.seen ?? "",
          able: "continue",
          unable: "cancel",
          busy: "wait",
        });
      },
      () => {},
    );

  return (
    <>
      <AnchoredMenu {...props} label="More actions" align="end">
        <DropdownMenuItem
          onPointerEnter={NameRunsDialog.preload}
          onFocus={NameRunsDialog.preload}
          onClick={() => setQuestion({ kind: "name-runs" })}
        >
          <TagIcon />
          Name each run
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {pausedAt ? (
          <>
            <DropdownMenuItem
              onClick={() =>
                isPublished && hasChanges
                  ? setQuestion({ kind: "publish" })
                  : askAboutRuns()
              }
            >
              <PlayIcon />
              Resume
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => setQuestion({ kind: "cancel-runs" })}
            >
              <CircleStopIcon />
              Cancel waiting runs
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem
            disabled={!isPublished}
            onClick={() => setQuestion({ kind: "pause" })}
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

      {question?.kind === "name-runs" && (
        <NameRunsDialog onClose={close} onFailed={close} />
      )}

      {question?.kind === "pause" && (
        <PauseDialog isBusy={isBusy} onClose={close} onPause={pause} />
      )}

      {question?.kind === "resume" && (
        <ResumeDialog
          {...question}
          workflowId={workflowId}
          onPlan={(plan) =>
            setQuestion((now) =>
              now?.kind === "resume" ? { ...now, plan } : now,
            )
          }
          hasChanges={hasChanges}
          isBusy={isBusy}
          onClose={close}
          onResume={(choice) =>
            run(
              () => resumeWith(choice),
              () => {},
            )
          }
        />
      )}

      <AlertDialog
        open={question?.kind === "cancel-runs"}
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
        open={question?.kind === "publish"}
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
            <Button variant="outline" disabled={isBusy} onClick={askAboutRuns}>
              Resume without them
            </Button>
            <Button
              disabled={isBusy || whyNot !== null}
              onClick={() =>
                publish({ onPublished: askAboutRuns, onRefused: close })
              }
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
