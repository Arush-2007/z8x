"use client";

import { ExternalLinkIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, useId } from "react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Messages, problemIn } from "../editor/panel/message";
import { PopUp } from "../editor/panel/pop-up";
import type { KeyFormState } from "./use-key-form";

/** The fields for a key: its name, its kind and the key itself. */
export function KeyFields({
  form,
  withName,
  iconOf,
}: {
  form: KeyFormState;
  /** False for a login that keeps its name, or whose app gives it one. */
  withName: boolean;
  /** The icon of an app, where several are offered. */
  iconOf?: (app: string) => ReactNode;
}) {
  const { type, types, typed, problems } = form;
  if (!type) return null;
  const { page } = type.way;
  return (
    <>
      {withName ? (
        <Field
          title="Name"
          placeholder="My API key"
          value={form.name}
          onChange={form.changeName}
          problem={problems.name}
        />
      ) : null}
      {types.length > 1 ? (
        <TypeField form={form} iconOf={iconOf} selected={type.id} />
      ) : null}
      {page ? (
        <div className="space-y-2">
          <p className="text-muted-foreground text-sm">{page.how}</p>
          <Button variant="outline" size="sm" asChild>
            <a href={page.url} target="_blank" rel="noreferrer">
              <ExternalLinkIcon className="size-4" />
              Get your key at {type.name}
            </a>
          </Button>
        </div>
      ) : null}
      {type.way.fields.map((field) => (
        <Field
          key={`${type.id}:${field.name}`}
          title={field.title}
          placeholder={field.placeholder}
          help={field.help}
          isSecret={field.isSecret}
          value={typed[field.name] ?? ""}
          onChange={(text) => form.change(field.name, text)}
          problem={problems[field.name]}
        />
      ))}
    </>
  );
}

function TypeField({
  form: { types, changeType },
  selected,
  iconOf,
}: {
  form: KeyFormState;
  selected: string;
  iconOf?: (app: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>Type</Label>
      <Select value={selected} onValueChange={changeType}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {types.map(({ id, name, login }) => (
            <SelectItem key={id} value={id}>
              <span className="flex items-center gap-2">
                {iconOf ? (
                  <span className="size-4">{iconOf(login.app)}</span>
                ) : null}
                {name}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Its pop-up says what belongs to no field, such as that a login is gone. */
export function SaveButton({
  problem,
  ...props
}: ComponentProps<typeof Button> & { problem: string | null }) {
  const id = useId();
  const messages = problem === null ? [] : [problem];
  return (
    <div data-problem={problemIn(messages)}>
      <Button aria-describedby={problem === null ? undefined : id} {...props} />
      <PopUp problem={problem} />
      <Messages id={id} messages={messages} />
    </div>
  );
}

/** What is wrong with it stands in a pop-up, which `HelpLayer` draws. */
export function Field({
  title,
  placeholder,
  help,
  isSecret = false,
  value,
  onChange,
  problem,
}: {
  title: string;
  placeholder?: string;
  help?: string;
  isSecret?: boolean;
  value: string;
  onChange: (text: string) => void;
  problem?: string;
}) {
  const id = useId();
  return (
    <div className="grid gap-2" data-problem={problem}>
      <PopUp problem={problem} />
      <Label
        htmlFor={id}
        data-error={problem !== undefined}
        className="data-[error=true]:text-destructive"
      >
        {title}
      </Label>
      <Input
        id={id}
        type={isSecret ? "password" : "text"}
        // The browser would fill in the password for this website otherwise.
        autoComplete={isSecret ? "new-password" : "off"}
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={problem !== undefined}
        aria-describedby={
          [help && `${id}-help`, problem && `${id}-problem`]
            .filter(Boolean)
            .join(" ") || undefined
        }
      />
      {help ? (
        <p id={`${id}-help`} className="text-muted-foreground text-sm">
          {help}
        </p>
      ) : null}
      <Messages id={`${id}-problem`} messages={problem ? [problem] : []} />
    </div>
  );
}
