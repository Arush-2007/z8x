"use client";

import { cleanStepName } from "@z8x/core/references";
import { type FormEvent, useState } from "react";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import type { StepPanelProps } from "../step-panel-props";

/** Stands in for the real settings panel. It shows the settings as JSON. */
export function StepPanel({
  step,
  node,
  usedNames,
  problems,
  onSave,
  onClose,
}: StepPanelProps) {
  const [name, setName] = useState(step.name);
  const [text, setText] = useState(JSON.stringify(step.settings, null, 2));
  const [wrong, setWrong] = useState<string | null>(null);

  const save = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = cleanStepName(name);
    if (!cleaned) return setWrong("Use letters, digits and _ for the name.");
    if (usedNames.includes(cleaned)) {
      return setWrong(`Another step has the name “${cleaned}”.`);
    }
    const settings = parsed(text);
    if (!settings) return setWrong("The settings must be a JSON object.");
    onSave({ name: cleaned, settings, connectionId: step.connectionId });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => open || onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{node.name}</DialogTitle>
          <DialogDescription>
            {node.input.description ?? node.description}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-4">
          <Label className="flex flex-col items-start gap-2">
            Name
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Label>
          <Label className="flex flex-col items-start gap-2">
            Settings
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              spellCheck={false}
              rows={12}
              className="w-full rounded-md border bg-background p-3 font-mono text-xs"
            />
          </Label>
          {(wrong || problems.length > 0) && (
            <ul className="list-disc pl-4 text-xs text-destructive">
              {wrong ? (
                <li>{wrong}</li>
              ) : (
                problems.map(({ setting, message }) => (
                  <li key={`${setting} ${message}`}>{message}</li>
                ))
              )}
            </ul>
          )}
          <Button type="submit" className="self-end">
            Save
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function parsed(text: string): StepPanelProps["step"]["settings"] | null {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? value
      : null;
  } catch {
    return null;
  }
}
