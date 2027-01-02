"use client";

import { cleanStepName } from "@z8x/core/references";
import { Pencil, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { LongText } from "../../components/long-text";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { showProblem } from "./help";
import { Messages } from "./message";

/**
 * The step's own name, with a pencil that opens a small window for a new one.
 * References hold the step's id, so a new name changes nothing else.
 */
export function StepTitle({
  name,
  usedNames,
  onRename,
}: {
  name: string;
  usedNames: string[];
  onRename: (name: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [typed, setTyped] = useState(name);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const refuse = (why: string) => {
    setProblem(why);
    input.current?.focus();
    requestAnimationFrame(() => showProblem(input.current));
  };
  const finish = () => {
    const wanted = typed.trim();
    if (wanted === "") return setIsOpen(false);
    const cleaned = cleanStepName(wanted);
    if (cleaned === "") {
      return refuse(
        "A name can have the letters A to Z, digits and _. Other letters cannot be used.",
      );
    }
    if (cleaned !== name && usedNames.includes(cleaned)) {
      return refuse("You can't name two nodes the same");
    }
    onRename(cleaned);
    setIsOpen(false);
  };
  return (
    <div className="flex items-center gap-1 text-muted-foreground text-sm">
      <LongText label="Step name">{name}</LongText>
      <Dialog
        open={isOpen}
        onOpenChange={(open) => {
          setIsOpen(open);
          setTyped(name);
          setProblem(null);
        }}
      >
        <DialogTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="Rename step"
            title="Rename step"
          >
            <Pencil className="size-3.5" />
          </Button>
        </DialogTrigger>
        <DialogContent
          showCloseButton={false}
          className="step-rename rounded-2xl border-border bg-card w-[min(426px,calc(100vw-32px))] sm:max-w-none"
          aria-describedby={undefined}
        >
          <DialogTitle>Rename step</DialogTitle>
          <form
            className="space-y-5"
            onSubmit={(event) => {
              event.preventDefault();
              finish();
            }}
          >
            <div className="space-y-2" data-problem={problem ?? undefined}>
              <Label
                htmlFor={id}
                className="font-normal text-[13px] text-muted-foreground"
              >
                Step name
              </Label>
              <Input
                ref={input}
                id={id}
                value={typed}
                onChange={(event) => {
                  setTyped(event.target.value);
                  setProblem(null);
                }}
                aria-invalid={problem !== null}
                aria-describedby={problem ? `${id}-error` : undefined}
              />
              <Messages
                id={`${id}-error`}
                messages={problem ? [problem] : []}
              />
            </div>
            <div className="flex justify-end gap-3">
              <Button
                type="button"
                variant="ghost"
                className="text-muted-foreground"
                onClick={() => setIsOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="min-w-22">
                Done
              </Button>
            </div>
          </form>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute top-3 right-3 text-muted-foreground"
            aria-label="Close"
            onClick={() => setIsOpen(false)}
          >
            <X />
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
