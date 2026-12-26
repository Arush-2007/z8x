"use client";

import { Loader2Icon, PauseIcon } from "lucide-react";
import { useState } from "react";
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
import { PAUSE_TEXTS } from "./texts";

export type Waiting = "hold" | "cancel";

export function PauseDialog({
  isBusy,
  onClose,
  onPause,
}: {
  isBusy: boolean;
  onClose: () => void;
  onPause: (waiting: Waiting) => void;
}) {
  const [waiting, setWaiting] = useState<Waiting>("hold");
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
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
        <Choice
          label="Runs that are waiting"
          value={waiting}
          disabled={isBusy}
          onChange={setWaiting}
          options={[
            {
              value: "hold",
              title: "Hold runs that are waiting",
              text: "They stay where they are. When you resume, you can let them go on with the version that is live by then.",
            },
            {
              value: "cancel",
              title: "Cancel them",
              text: PAUSE_TEXTS.cancelling,
            },
          ]}
        />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isBusy}>Cancel</AlertDialogCancel>
          <Button disabled={isBusy} onClick={() => onPause(waiting)}>
            {isBusy ? <Loader2Icon className="animate-spin" /> : <PauseIcon />}
            Pause
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
