"use client";

import type {
  ColourRuleSettings,
  DescribedSchema,
} from "@z8x/core/node-format";
import {
  BoldIcon,
  ChevronLeftIcon,
  ItalicIcon,
  StrikethroughIcon,
  Trash2Icon,
} from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../../components/ui/alert-dialog";
import { Button } from "../../../components/ui/button";
import { type Form, type FormValue, placeIn, settingsOf } from "../form";
import { Messages } from "../message";
import { useProblems } from "../panel-context";
import { SettingsForm } from "../settings-form";
import { ColourField } from "./colour-field";
import { StylePreview } from "./previews";
import { AUTOMATIC, hasStyle, NO_STYLE } from "./rule-text";

const TEXT_STYLES = [
  { name: "bold", Icon: BoldIcon },
  { name: "italic", Icon: ItalicIcon },
  { name: "strikethrough", Icon: StrikethroughIcon },
] as const;

/** One rule, in the place of all settings of the step. */
export function RulePage({
  heading,
  isNew,
  schema,
  form,
  rule,
  title,
  columns,
  place,
  onChange,
  onSave,
  onCancel,
  onDelete,
}: {
  heading: string;
  isNew: boolean;
  /** Of one rule. */
  schema: DescribedSchema;
  form: Form;
  rule: ColourRuleSettings;
  title: string;
  columns: string[];
  place: string;
  onChange: (form: Form) => void;
  /** Goes back if the rule is right. Else gives why it could not be checked. */
  onSave: () => Promise<string | null>;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const id = useId();
  const pageRef = useRef<HTMLFormElement>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const styleProblems = [
    ...useProblems(placeIn(place, "background")),
    ...useProblems(placeIn(place, "textColour")),
  ];

  // Only once the page is on the screen.
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      pageRef.current?.querySelector("input")?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, []);

  const others: DescribedSchema = Object.assign({}, schema, {
    properties: Object.fromEntries(
      Object.entries(schema.properties ?? {}).filter(
        ([name]) => !Object.hasOwn(NO_STYLE, name),
      ),
    ),
  });
  const colours = settingsOf(schema).filter(
    ({ field }) => field.kind === "colour",
  );
  const set = (values: Record<string, FormValue>) => {
    setFailure(null);
    onChange({ ...form, values: { ...form.values, ...values } });
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    // The form of the step is around this one in React, though not on the page.
    event.stopPropagation();
    if (event.target !== event.currentTarget) return;
    setFailure(null);
    setFailure(await onSave());
    requestAnimationFrame(() =>
      pageRef.current
        ?.querySelector('[data-slot="form-message"]')
        ?.scrollIntoView({ block: "center" }),
    );
  };

  return (
    <form
      ref={pageRef}
      onSubmit={save}
      noValidate
      aria-label={heading}
      className="min-w-0 space-y-6"
    >
      <div className="grid grid-cols-[1fr_auto_1fr] items-center border-b pb-3">
        <Button
          type="button"
          variant="link"
          size="sm"
          className="justify-self-start px-0 has-[>svg]:px-0"
          onClick={onCancel}
        >
          <ChevronLeftIcon className="size-4" />
          Rules
        </Button>
        <h3 className="font-medium text-sm">{heading}</h3>
      </div>

      <SettingsForm
        schema={others}
        form={form}
        onChange={(form) => {
          setFailure(null);
          onChange(form);
        }}
        place={place}
      />

      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own */}
      <div role="group" aria-labelledby={`${id}-style`} className="space-y-2">
        <div className="flex min-h-5 items-center justify-between gap-3">
          <p id={`${id}-style`} className="font-medium text-sm">
            Style
          </p>
          {hasStyle(rule) ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto px-0 py-0"
              onClick={() => set({ ...NO_STYLE })}
            >
              Clear style
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {colours.map((setting) => (
            <div key={setting.name} className="min-w-36 flex-1">
              <ColourField
                setting={setting}
                place={placeIn(place, setting.name)}
                value={String(form.values[setting.name] ?? "")}
                onChange={(colour) => set({ [setting.name]: colour })}
                isSmall={false}
                control={{
                  id: `${id}-${setting.name}`,
                  "aria-invalid": styleProblems.length > 0,
                  "aria-describedby":
                    styleProblems.length > 0 ? `${id}-messages` : undefined,
                }}
                {...(setting.name === "background"
                  ? { none: "No fill" }
                  : { none: "Automatic", noneColour: AUTOMATIC })}
              />
            </div>
          ))}
          {TEXT_STYLES.map(({ name, Icon }) => (
            <Button
              key={name}
              type="button"
              variant="outline"
              size="icon"
              aria-label={schema.properties?.[name]?.title ?? name}
              aria-pressed={rule[name]}
              className="aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
              onClick={() => set({ [name]: !rule[name] })}
            >
              <Icon className="size-4" />
            </Button>
          ))}
        </div>
        <Messages id={`${id}-messages`} messages={styleProblems} />
      </div>

      <StylePreview rule={rule} columns={columns} />
      {failure ? (
        <p role="alert" className="text-destructive text-sm">
          {failure}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
        {isNew ? null : (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto text-destructive hover:text-destructive"
            onClick={() => setIsDeleting(true)}
          >
            <Trash2Icon className="size-4" />
            Delete rule
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit">{isNew ? "Add rule" : "Save rule"}</Button>
      </div>

      <AlertDialog open={isDeleting} onOpenChange={setIsDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this rule?</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">
              “{title}” will be removed. Another rule may then colour the same
              rows.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep rule</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={onDelete}
            >
              Delete rule
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
