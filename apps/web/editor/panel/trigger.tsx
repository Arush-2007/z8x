"use client";

import type { NodeDescription } from "@z8x/core/node-format";
import { RefreshCwIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "../../components/toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { CopyButton } from "./copy-button";
import {
  type Answer,
  makeNewAddress,
  type PublishedTrigger,
  readTrigger,
  type Webhook,
} from "./requests";
import { stepsIn } from "./setup-text";

/**
 * What a published trigger adds to its panel: the address of a webhook, and why
 * a trigger that watches something is silent.
 */
export function TriggerPart({
  start,
  workflowId,
  stepId,
}: {
  start: NodeDescription["start"];
  workflowId: string;
  stepId: string;
}) {
  const [answer, setAnswer] = useState<Answer<{
    trigger: PublishedTrigger | null;
  }> | null>(null);
  const isWebhook = start === "webhook";
  // The others have neither an address nor anything to watch.
  const hasPart = isWebhook || start === "check";

  useEffect(() => {
    if (!hasPart) return;
    let isOpen = true;
    readTrigger(workflowId, stepId).then((next) => {
      if (isOpen) setAnswer(next);
    });
    return () => {
      isOpen = false;
    };
  }, [hasPart, workflowId, stepId]);

  if (!hasPart) return null;
  if (!answer) {
    return isWebhook ? (
      <p className="text-muted-foreground text-sm">Loading…</p>
    ) : null;
  }
  if ("problem" in answer) {
    return (
      <p role="alert" className="text-destructive text-sm">
        {answer.problem}
      </p>
    );
  }
  const { trigger } = answer;
  if (!trigger) {
    return isWebhook ? (
      <p className="text-muted-foreground text-sm">
        Publish the workflow once to get its address.
      </p>
    ) : null;
  }
  return (
    <>
      <WhySilent trigger={trigger} />
      {trigger.webhook ? (
        <WebhookPart
          webhook={trigger.webhook}
          onNewAddress={async () => {
            const made = await makeNewAddress(workflowId, stepId);
            if ("problem" in made) return toast.error(made.problem);
            setAnswer({ trigger: { ...trigger, webhook: made.webhook } });
            toast.success("New address made — the old one no longer works");
          }}
        />
      ) : null}
    </>
  );
}

function WhySilent({
  trigger: { failures, error },
}: {
  trigger: PublishedTrigger;
}) {
  if (failures === 0 && error === null) return null;
  return (
    <div
      role="alert"
      className="space-y-1 rounded-md border border-destructive/50 p-3 text-sm"
    >
      <p className="font-medium text-destructive">
        {failures > 0
          ? "This trigger cannot start the workflow right now"
          : "Something in what is watched needs correcting"}
      </p>
      <p className="break-words text-muted-foreground">
        {error ?? "It could not look for changes."}
        {failures > 1 ? ` It has failed ${failures} times in a row.` : null}
      </p>
    </div>
  );
}

function WebhookPart({
  webhook: { address, text },
  onNewAddress,
}: {
  webhook: Webhook;
  onNewAddress: () => Promise<unknown>;
}) {
  const id = useId();
  const [isAsking, setIsAsking] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const steps = text ? stepsIn(text) : [];
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={`${id}-address`}>Webhook URL</Label>
        <div className="flex gap-2">
          <Input
            id={`${id}-address`}
            value={address}
            readOnly
            className="font-mono text-sm"
          />
          <CopyButton
            value={address}
            label="Copy webhook URL"
            copied="Webhook URL copied"
            size="icon"
            variant="outline"
          />
        </div>
      </div>

      {text ? (
        <div className="space-y-2">
          <Label>
            {steps.length > 0 ? "Script to paste" : "How to send to it"}
          </Label>
          {steps.length > 0 ? (
            <ol className="list-inside list-decimal space-y-1 text-muted-foreground text-sm">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          ) : null}
          <pre className="themed-scrollbar max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3 font-mono text-xs">
            {text}
          </pre>
          <CopyButton
            value={text}
            label={steps.length > 0 ? "Copy script" : "Copy text"}
            copied={steps.length > 0 ? "Script copied" : "Text copied"}
            size="sm"
            variant="outline"
          />
        </div>
      ) : null}

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isWorking}
        onClick={() => setIsAsking(true)}
      >
        <RefreshCwIcon className="size-4" />
        Make a new address
      </Button>
      <AlertDialog open={isAsking} onOpenChange={setIsAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Make a new address?</AlertDialogTitle>
            <AlertDialogDescription>
              The old address stops working at once. Whatever sends to it now
              must be given the new one.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                setIsWorking(true);
                await onNewAddress();
                setIsWorking(false);
              }}
            >
              Make a new address
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
