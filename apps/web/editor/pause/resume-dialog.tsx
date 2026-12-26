"use client";

import type {
  HeldRuns,
  ResumeChoice,
  ResumePlan,
} from "@z8x/adapters/postgres";
import { Loader2Icon, PlayIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";
import { Button } from "../../components/ui/button";
import { Choice } from "../choice";
import { planResumeAction } from "./actions";
import { busyText, heldText, movedText, PAUSE_TEXTS, runs } from "./texts";

/** How often to look whether the busy runs are done. */
const LOOK_AGAIN_MS = 2_000;

/** Asks what happens to the runs that were held. */
export function ResumeDialog({
  workflowId,
  plan,
  isChanged,
  hasChanges,
  isBusy,
  onPlan,
  onClose,
  onResume,
}: {
  workflowId: string;
  plan: ResumePlan;
  /** The plan is another one than the person saw a moment ago. */
  isChanged: boolean;
  /** The draft has changes that these runs will not get. */
  hasChanges: boolean;
  isBusy: boolean;
  /** The busy runs have changed, and the plan with them. */
  onPlan: (plan: ResumePlan) => void;
  onClose: () => void;
  onResume: (choice: ResumeChoice) => void;
}) {
  const [able, setAble] = useState<ResumeChoice["able"]>("continue");
  const [unable, setUnable] = useState<ResumeChoice["unable"]>("cancel");
  const [whileBusy, setWhileBusy] = useState<ResumeChoice["busy"]>("wait");
  const { seen, version, older, busy, groups } = plan;
  // What was chosen for other runs may not fit these.
  const [chosenFor, setChosenFor] = useState(seen);
  if (chosenFor !== seen) {
    setChosenFor(seen);
    setAble("continue");
    setUnable("cancel");
  }
  const isWaiting = busy > 0 && whileBusy === "wait";
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new plan starts the next wait
  useEffect(() => {
    if (!isWaiting || isBusy) return;
    let isGone = false;
    const look = async () => {
      // Without a connection it goes on trying.
      const next = await planResumeAction(workflowId).catch(() => null);
      if (isGone) return;
      // Without a plan, somebody else has resumed it, and the answer says so.
      if (next) {
        if (next.plan) onPlan(next.plan);
        else onResume({ seen, able, unable, busy: "wait" });
      } else timer = setTimeout(look, LOOK_AGAIN_MS);
    };
    let timer = setTimeout(look, LOOK_AGAIN_MS);
    return () => {
      isGone = true;
      clearTimeout(timer);
    };
  }, [isWaiting, isBusy, workflowId, plan]);
  const moving = groups.filter((group) => group.canMove);
  const stuck = groups.filter((group) => !group.canMove);
  const sum = (some: HeldRuns[]) =>
    some.reduce((all, group) => all + group.runs, 0);
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Resume this workflow?</AlertDialogTitle>
          <AlertDialogDescription>{heldText(plan)}</AlertDialogDescription>
        </AlertDialogHeader>
        {isChanged && (
          <p role="alert" className="rounded-md bg-muted p-3 text-sm">
            Something has changed since you opened this, so nothing was done
            yet. Look at it again before you resume.
          </p>
        )}
        {hasChanges && (
          <p className="text-sm">{PAUSE_TEXTS.changesNotPublished}</p>
        )}
        {moving.length > 0 && (
          <Part
            title={
              stuck.length > 0
                ? `${runs(sum(moving))} can go on with the live version`
                : null
            }
          >
            <Choice
              label="Runs that can go on"
              value={able}
              disabled={isBusy}
              onChange={setAble}
              options={[
                {
                  value: "continue",
                  title:
                    older > 0
                      ? "Continue with the version that is live now"
                      : "Continue",
                  text: `With version ${version}, from where each run is now. What is done is not repeated.`,
                },
                {
                  value: "cancel",
                  title:
                    sum(moving) === 1 ? "Cancel this run" : "Cancel these runs",
                  text: "Stopped for good.",
                },
              ]}
            />
            {older > 0 && able === "continue" && (
              <Groups groups={moving} textOf={movedText} />
            )}
          </Part>
        )}
        {stuck.length > 0 && (
          <Part
            title={`${runs(sum(stuck))} cannot go on with the live version`}
          >
            <Groups groups={stuck} textOf={({ reason }) => reason} />
            <Choice
              label="Runs that cannot go on"
              value={unable}
              disabled={isBusy}
              onChange={setUnable}
              options={[
                {
                  value: "cancel",
                  title: "Cancel",
                  text: "Stopped for good.",
                },
                {
                  value: "finish",
                  title: "Finish with the old version",
                  text: "Careful: what you have corrected since is still wrong in the old version.",
                },
              ]}
            />
          </Part>
        )}
        {busy > 0 && (
          <Part title={busyText(busy)}>
            <Choice
              label="Runs that are being worked on"
              value={whileBusy}
              disabled={isBusy}
              onChange={setWhileBusy}
              options={[
                {
                  value: "wait",
                  title: "Wait until they are done or have to wait",
                  text: "Then you can decide about them as well. This looks again by itself.",
                },
                {
                  value: "keep",
                  title: "Resume now, they keep the old version",
                  text: "Careful: what you have corrected since is still wrong in the old version.",
                },
              ]}
            />
          </Part>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isBusy}>
            Keep it paused
          </AlertDialogCancel>
          <Button
            disabled={isBusy || isWaiting}
            onClick={() => onResume({ seen, able, unable, busy: whileBusy })}
          >
            {isBusy || isWaiting ? (
              <Loader2Icon className="animate-spin" />
            ) : (
              <PlayIcon />
            )}
            {isWaiting ? "Waiting…" : "Resume"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const Part = ({
  title,
  children,
}: {
  title: string | null;
  children: ReactNode;
}) => (
  <section className="space-y-2">
    {title && <h3 className="text-sm font-medium">{title}</h3>}
    {children}
  </section>
);

/** Runs that are equally far, with what is true for all of them. */
function Groups<Group extends HeldRuns>({
  groups,
  textOf,
}: {
  groups: Group[];
  textOf: (group: Group) => string;
}) {
  return (
    <ul className="max-h-40 space-y-1 overflow-y-auto text-sm text-muted-foreground">
      {groups.map((group) => {
        const text = textOf(group);
        return (
          <li key={text}>
            <span className="font-medium text-foreground">
              {runs(group.runs)}:
            </span>{" "}
            {text}
          </li>
        );
      })}
    </ul>
  );
}
