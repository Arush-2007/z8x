"use client";

import { ClipboardListIcon, RefreshCwIcon } from "lucide-react";
import { LongText } from "../../../components/long-text";
import { Button } from "../../../components/ui/button";
import type { FieldProps } from "../fields/field-props";
import { FileButton } from "./file-button";
import { useChosenForm } from "./form-context";

/** The form, and below it the questions whose answers the next steps can use. */
export function GoogleFormField({
  setting,
  value,
  control,
}: FieldProps<string>) {
  const chosen = useChosenForm();
  const { seen, isReading, isChoosing, reload } = chosen;
  const questions = seen?.questions?.filter(({ isGone }) => !isGone);
  return (
    <div className="space-y-3">
      <FileButton
        kind="form"
        icon={
          <ClipboardListIcon className="size-4 text-violet-600 dark:text-violet-400" />
        }
        value={value}
        name={value === "" ? "" : seen?.form || value}
        state={chosen}
        setting={setting}
        control={control}
      />
      {value === "" || isChoosing ? null : (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 text-sm" aria-live="polite">
            <p className="font-medium">
              {questions
                ? counted(questions.length)
                : isReading
                  ? "Loading questions…"
                  : "The questions of this form were not read."}
            </p>
            {questions?.length ? (
              <LongText label="Questions" className="text-muted-foreground">
                {questions.map(({ title }) => title).join(", ")}
              </LongText>
            ) : null}
            {questions?.length === 0 ? (
              <p className="text-muted-foreground">
                Add questions in Google Forms, and reload them here.
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0 text-primary"
            disabled={isReading}
            onClick={reload}
          >
            <RefreshCwIcon
              className={isReading ? "size-4 animate-spin" : "size-4"}
            />
            Reload
          </Button>
        </div>
      )}
    </div>
  );
}

const counted = (count: number): string =>
  count === 0
    ? "This form has no questions yet"
    : count === 1
      ? "1 question"
      : `${count} questions`;
