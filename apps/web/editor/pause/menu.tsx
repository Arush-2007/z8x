"use client";

import { Loader2Icon, PauseIcon, PlayIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "../../components/toast";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";
import { AnchoredMenu } from "../../components/ui/anchored-menu";
import { Button } from "../../components/ui/button";
import { DropdownMenuItem } from "../../components/ui/dropdown-menu";
import type { MenuProps } from "../../components/use-menu";
import { useChange } from "../../lib/use-change";
import { pauseAction } from "../actions";
import { useEditor } from "../editor-context";
import { useValue } from "../lib/value";
import { usePublish } from "../use-publish";
import { PAUSE_TEXTS } from "./texts";

/** Pause and Resume, with the questions they ask first. */
export function PauseMenu(props: MenuProps) {
  const { session } = useEditor();
  const { pausedAt } = useValue(session.pause);
  const { isPublished, hasChanges } = useValue(session.publication);
  const [question, setQuestion] = useState<"pause" | "resume" | null>(null);
  const { isPending, run } = useChange();
  const { isPublishing, publish, whyNot } = usePublish();
  const isBusy = isPending || isPublishing;
  const close = () => setQuestion(null);

  const setPaused = (paused: boolean) =>
    run(
      () => pauseAction(session.workflowId, paused),
      (pause) => {
        session.pause.set({ ...session.pause.get(), ...pause });
        toast.success(paused ? "Workflow paused" : "Workflow resumed");
        close();
      },
    );

  return (
    <>
      <AnchoredMenu {...props} label="More actions" align="end">
        {pausedAt ? (
          <DropdownMenuItem
            onClick={() =>
              isPublished && hasChanges
                ? setQuestion("resume")
                : setPaused(false)
            }
          >
            <PlayIcon />
            Resume
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            disabled={!isPublished}
            onClick={() => setQuestion("pause")}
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

      <AlertDialog
        open={question === "pause"}
        onOpenChange={(open) => !open && close()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Pause this workflow?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <ul className="list-disc space-y-1 pl-4 text-left">
                {PAUSE_TEXTS.effects.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBusy}>Cancel</AlertDialogCancel>
            <Button disabled={isBusy} onClick={() => setPaused(true)}>
              {isBusy ? (
                <Loader2Icon className="animate-spin" />
              ) : (
                <PauseIcon />
              )}
              Pause
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={question === "resume"}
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
            <Button
              variant="outline"
              disabled={isBusy}
              onClick={() => setPaused(false)}
            >
              Resume without them
            </Button>
            <Button
              disabled={isBusy || whyNot !== null}
              onClick={() =>
                publish({
                  onPublished: () => setPaused(false),
                  onRefused: close,
                })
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
