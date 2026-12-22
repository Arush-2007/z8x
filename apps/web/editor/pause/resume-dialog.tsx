"use client";

import type {
  HeldRuns,
  ResumeChoice,
  ResumePlan,
} from "@z8x/adapters/postgres";
import { Loader2Icon, PlayIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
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
import { Choice } from "./choice";
import { heldText, movedText, PAUSE_TEXTS, runs } from "./texts";

/** Asks what happens to the runs that were held. */
export function ResumeDialog({
  plan,
  isChanged,
  hasChanges,
  isBusy,
  onClose,
  onResume,
}: {
  plan: ResumePlan;
  /** The plan is another one than the person saw a moment ago. */
  isChanged: boolean;
  /** The draft has changes that these runs will not get. */
  hasChanges: boolean;
  isBusy: boolean;
  onClose: () => void;
  onResume: (choice: ResumeChoice) => void;
}) {
  const [able, setAble] = useState<ResumeChoice["able"]>("continue");
  const [unable, setUnable] = useState<ResumeChoice["unable"]>("cancel");
  const { seen, version, held, older, busy, groups } = plan;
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
          <p className="text-sm text-muted-foreground">
            {busy === 1 ? "1 more run is" : `${busy} more runs are`} being
            worked on right now with an older version, and{" "}
            {busy === 1 ? "keeps" : "keep"} it to the end. To change that, wait
            a moment before you resume.
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isBusy}>
            Keep it paused
          </AlertDialogCancel>
          <Button
            disabled={isBusy}
            onClick={() => onResume({ seen, able, unable })}
          >
            {isBusy ? <Loader2Icon className="animate-spin" /> : <PlayIcon />}
            {held > 0 ? "Resume" : "Resume now"}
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
