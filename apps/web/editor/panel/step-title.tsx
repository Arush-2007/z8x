"use client";

import { cleanStepName } from "@z8x/core/references";
import { Pencil } from "lucide-react";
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

export function StepTitle({
  name,
  usedNames,
  onRename,
}: {
  name: string;
  usedNames: string[];
  onRename: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(name);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const finish = () => {
    const cleaned = cleanStepName(typed.trim());
    if (
      typed.trim() &&
      (!cleaned || (cleaned !== name && usedNames.includes(cleaned)))
    ) {
      setProblem(
        !cleaned
          ? "A name can have the letters A to Z, digits and _. Other letters cannot be used."
          : "You can't name two nodes the same",
      );
      input.current?.focus();
      return;
    }
    if (cleaned) onRename(cleaned);
    setOpen(false);
  };
  return (
    <div className="flex items-center gap-1 text-muted-foreground text-sm">
      <LongText label="Step name">{name}</LongText>
      <Dialog
        open={open}
        onOpenChange={(show) => {
          setOpen(show);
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
          className="step-rename rounded-2xl border-border bg-card sm:max-w-[426px]"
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
            <div className="space-y-2">
              <Label htmlFor={id}>Step name</Label>
              <Input
                ref={input}
                id={id}
                value={typed}
                onChange={(event) => {
                  setTyped(event.target.value);
                  setProblem(null);
                }}
                aria-invalid={!!problem}
                aria-describedby={problem ? id + "-error" : undefined}
              />
              {problem ? (
                <p
                  role="alert"
                  id={id + "-error"}
                  className="text-destructive text-sm"
                >
                  {problem}
                </p>
              ) : null}
            </div>
            <div className="flex justify-end gap-3">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="min-w-22">
                Done
              </Button>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute top-3 right-3"
              aria-label="Close"
              onClick={() => setOpen(false)}
            >
              ×
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
