"use client";

import type { DescribedSchema } from "@z8x/core/node-format";
import { Ellipsis, Plus, Trash2, X } from "lucide-react";
import { type ComponentType, type ReactNode, useId, useState } from "react";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import { cn } from "../../lib/utils";
import type { FieldProps } from "./fields/field-props";
import { JsonField } from "./fields/json-field";
import {
  CodeField,
  FormulaField,
  type ProgramProps,
} from "./fields/program-fields";
import { NameAndValueField } from "./fields/rows-field";
import { ScheduleField } from "./fields/schedule-field";
import {
  ChoiceField,
  LongTextField,
  NumberField,
  TextField,
  TimeZoneField,
  YesNoField,
} from "./fields/simple-fields";
import {
  type Form,
  type FormValue,
  ITSELF,
  type ListItem,
  newItem,
  placeIn,
  type Row,
  type Setting,
  settingsOf,
  shownSettings,
} from "./form";
import { Help, HelpButton } from "./help";
import { Messages } from "./message";
import { usePanel, useProblems } from "./panel-context";
import { SheetColumnsField } from "./sheet/sheet-columns-field";
import {
  GoogleSheetField,
  SheetColumnField,
  SheetTabField,
} from "./sheet/sheet-fields";

type Kind = Setting["field"]["kind"];

/**
 * One component for each kind of field, and none for any node. A new kind that
 * is missing here does not compile.
 */
const FIELDS = {
  text: TextField,
  "long-text": LongTextField,
  number: NumberField,
  "yes-no": YesNoField,
  "name-and-value": NameAndValueField,
  choice: ChoiceField,
  schedule: ScheduleField,
  "time-zone": TimeZoneField,
  json: JsonField,
  list: ListField,
  code: CodeField,
  formula: FormulaField,
  "google-sheet": GoogleSheetField,
  "sheet-tab": SheetTabField,
  "sheet-column": SheetColumnField,
  "sheet-columns": SheetColumnsField,
  "row-match": RowMatchField,
  // Each takes the kind of value that `form.ts` makes for it.
} satisfies Record<Kind, unknown> as unknown as Record<
  Kind,
  ComponentType<FieldProps & Pick<ProgramProps, "values">>
>;

/** These have labels of their own, or need none. */
const WITHOUT_LABEL: Kind[] = ["formula", "code", "schedule"];
/** These show their messages or their help text in a place of their own. */
const WITH_OWN_MESSAGES: Kind[] = ["formula"];
const WITH_OWN_HELP: Kind[] = ["schedule"];

/** The setting that holds what a formula or code uses, in every node with one. */
const VALUES = "values";

/** Every setting that a schema describes, for a node or for one item of a list. */
export function SettingsForm({
  schema,
  form,
  onChange,
  place = "",
  part = "all",
  remove,
}: {
  schema: DescribedSchema;
  form: Form;
  onChange: (form: Form, changed: string) => void;
  /** Where these settings are, such as `cases.0`. */
  place?: string;
  /** The settings of a step that stand in Options are left out of its panel. */
  part?: "all" | "panel" | "options";
  /** The button that removes a question, at the end of its line. */
  remove?: ReactNode;
}) {
  const shown = shownSettings(schema, form);
  const line = lineOf(schema);
  const program = shown.find(({ field }) => isProgram(field.kind));
  // Shown together with the formula or code that uses them.
  const valuesSetting =
    program &&
    shown.find(
      ({ name, field }) => name === VALUES && field.kind === "name-and-value",
    );

  const change = (values: Record<string, FormValue>, changed: string) =>
    onChange(
      { ...form, values: { ...form.values, ...values } },
      placeIn(place, changed),
    );

  const show = (setting: Setting) => (
    <SettingField
      key={setting.name}
      setting={setting}
      place={placeIn(place, setting.name)}
      value={form.values[setting.name] ?? ""}
      onChange={(value) => change({ [setting.name]: value }, setting.name)}
      isInLine={line.includes(setting.name)}
      help={helpFor(setting, form)}
      values={
        setting === program && valuesSetting
          ? {
              title: valuesSetting.schema.title ?? valuesSetting.name,
              place: placeIn(place, valuesSetting.name),
              rows: form.values[valuesSetting.name] as Row[],
              onChange: (text, rows) =>
                change(
                  { [setting.name]: text, [valuesSetting.name]: rows },
                  setting.name,
                ),
            }
          : null
      }
    />
  );

  const settings = shown.filter((setting) => setting !== valuesSetting);
  if (line.length === 0) {
    return settings
      .filter(
        ({ field }) =>
          part === "all" ||
          (field.group !== undefined) === (part === "options"),
      )
      .map(show);
  }
  const inLine = settings.filter(({ name }) => line.includes(name));
  const options = settings.filter(({ field }) => field.group !== undefined);
  return settings.map((setting) => {
    if (options.includes(setting)) return null;
    if (!inLine.includes(setting)) return show(setting);
    // The whole question is shown in the place of its first setting.
    if (setting !== inLine[0]) return null;
    return (
      <Question
        key="question"
        isAboutColumn={setting.field.kind === "sheet-column"}
        line={inLine.map(({ name }) => placeIn(place, name))}
        places={options.map(({ name }) => placeIn(place, name))}
        isChanged={options.some((one) => isChanged(one, form.values[one.name]))}
        options={options.map(show)}
        remove={remove}
      >
        {inLine.map(show)}
      </Question>
    );
  });
}

/**
 * The settings of a `comparison` that stand in one line: what it is about, which
 * is the setting before the operator, the operator, and the value. Empty for
 * settings that ask no question.
 */
function lineOf({ properties = {} }: DescribedSchema): string[] {
  const names = Object.keys(properties);
  const at = names.indexOf("operator");
  const isQuestion =
    at > 0 &&
    properties.operator?.field?.kind === "choice" &&
    names.includes("compareTo");
  return isQuestion ? [names[at - 1] ?? "", "operator", "compareTo"] : [];
}

/** The settings of a step that stand in Options, beside the panel. */
export const inOptions = (schema: DescribedSchema, form: Form): Setting[] =>
  // A question has them below its line.
  lineOf(schema).length > 0
    ? []
    : shownSettings(schema, form).filter(
        ({ field }) => field.group !== undefined,
      );

function Question({
  isAboutColumn,
  line,
  places,
  isChanged,
  children,
  options,
  remove,
}: {
  /** A list of columns needs less room than a text. */
  isAboutColumn: boolean;
  /** Where its fields are saved, for what is wrong with them. */
  line: string[];
  /** The same for its options. */
  places: string[];
  isChanged: boolean;
  children: ReactNode;
  options: ReactNode;
  remove: ReactNode;
}) {
  const [isOpened, setIsOpened] = useState(false);
  const { problems } = usePanel();
  // A message must never stay folded away.
  const isOpen = isOpened || places.some((place) => problems.has(place));
  return (
    <div className="question">
      <div className="question-line">
        <div className="question-fields" data-about-column={isAboutColumn}>
          {children}
        </div>
        {places.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="relative mt-1 size-8"
            aria-label="Comparison options"
            aria-description={isChanged ? "Some are on" : undefined}
            aria-expanded={isOpen}
            onClick={() => setIsOpened(!isOpen)}
          >
            <Ellipsis />
            {isChanged ? (
              <span className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
            ) : null}
          </Button>
        ) : null}
        {remove}
      </div>
      {line.map((place) => (
        <LineMessages key={place} place={place} />
      ))}
      {places.length > 0 && isOpen ? (
        <div className="mt-4 space-y-4 border-t pt-4">{options}</div>
      ) : null}
    </div>
  );
}

/** The fields of a question are narrow, so this has the whole width below them. */
const LineMessages = ({ place }: { place: string }) => {
  const messages = useProblems(place);
  return messages.length > 0 ? (
    <div className="mt-1.5">
      <Messages id={idBelowLine(place)} messages={messages} />
    </div>
  ) : null;
};
const idBelowLine = (place: string) => `${place}-messages`;

const isProgram = (kind: Kind) => kind === "formula" || kind === "code";

/** Whether a folded setting has anything in it that a person may want to know. */
export function isChanged({ schema }: Setting, value: FormValue | undefined) {
  if (Array.isArray(value)) return value.length > 0;
  if (value !== null && typeof value === "object") {
    return value.rows.length > 0 || value.text !== "";
  }
  return String(value ?? "") !== String(schema.default ?? "");
}

function SettingField({
  setting,
  place,
  value,
  onChange,
  isInLine,
  help: helpText,
  values,
}: Omit<FieldProps, "control"> & {
  /** One field of a question. Its label is hidden, and its messages stand below. */
  isInLine: boolean;
  help: string | undefined;
  values: (NonNullable<ProgramProps["values"]> & { place: string }) | null;
}) {
  const id = useId();
  const { title } = setting.schema;
  const { kind } = setting.field;
  const Field = FIELDS[kind];
  const own = useProblems(place);
  const ofValues = useProblems(values?.place ?? place);
  const messages = values ? [...own, ...ofValues] : own;
  const shownBelow = WITH_OWN_MESSAGES.includes(kind)
    ? values
      ? ofValues
      : []
    : messages;
  const messagesId = isInLine ? idBelowLine(place) : `${id}-messages`;
  const help = WITH_OWN_HELP.includes(kind) ? undefined : helpText;

  // The items of such a list say what they are: “Case 1”.
  const isGroupList =
    kind === "list" && setting.schema.items?.properties !== undefined;
  const label =
    WITHOUT_LABEL.includes(kind) || isGroupList ? null : (
      <Label
        id={`${id}-label`}
        htmlFor={id}
        data-error={messages.length > 0}
        className={cn(
          "data-[error=true]:text-destructive",
          "text-muted-foreground font-normal text-[13px]",
          isInLine && "sr-only",
        )}
      >
        {title}
      </Label>
    );
  const name = title ?? setting.name;
  const field = (
    <Field
      setting={setting}
      place={place}
      value={value}
      onChange={onChange}
      values={values}
      control={{
        id,
        "aria-invalid": messages.length > 0,
        "aria-describedby":
          [help && `${id}-help`, messages.length > 0 && messagesId]
            .filter(Boolean)
            .join(" ") || undefined,
      }}
    />
  );
  return (
    <Help
      id={`${id}-help`}
      text={help}
      className={cn(
        "setting grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5",
        kind === "yes-no" && "step-toggle",
        isProgram(kind) && "gap-4",
      )}
    >
      <div className="setting-label">
        {label}
        <HelpButton
          name={name}
          title={label ? undefined : name}
          text={withOptions(help, setting)}
        />
      </div>
      {field}
      {isInLine ? null : <Messages id={messagesId} messages={shownBelow} />}
    </Help>
  );
}

/** The help text of a setting, with what fits the setting that it depends on. */
function helpFor({ schema, field }: Setting, form: Form): string | undefined {
  const { helpWhen } = field;
  const more = helpWhen?.texts[String(form.values[helpWhen.setting] ?? "")];
  return [schema.description, more].filter(Boolean).join(" ") || undefined;
}

/** On a touch screen, the help text of a choice also explains its options. */
function withOptions(
  help: string | undefined,
  { field }: Setting,
): string | undefined {
  if (field.kind !== "choice") return help;
  const options = Object.entries(field.helps ?? {}).map(
    ([option, text]) => `${field.names[option] ?? option}: ${text}`,
  );
  return [help, ...options].filter(Boolean).join("\n\n");
}

/** Repeats the fields of one item, such as a case of Switch. */
function ListField({
  setting: { schema, field },
  value,
  onChange,
  place,
  control,
}: FieldProps<ListItem[]>) {
  const items = schema.items ?? {};
  const itemName = field.kind === "list" ? field.itemName : "";
  const least = Number(schema.minItems ?? 0);
  const canRemove = value.length > least;
  const removeButton = (item: ListItem, index: number) =>
    canRemove ? (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => onChange(value.filter((other) => other !== item))}
        aria-label={`Remove ${itemName} ${index + 1}`}
      >
        <Trash2 className="size-4" />
      </Button>
    ) : null;
  const change = (item: ListItem, form: Form) =>
    onChange(
      value.map((other) => (other === item ? { ...item, form } : other)),
    );
  const isGroups = items.properties !== undefined;

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      {...control}
      aria-label={schema.title}
      className={isGroups ? "space-y-6" : "space-y-2"}
    >
      {value.map((item, index) =>
        isGroups ? (
          <div
            key={item.key}
            className="space-y-4 border-t pt-4 first:border-0 first:pt-0"
          >
            <div className="flex items-center justify-between">
              <span className="font-medium text-sm">
                {capitalized(itemName)} {index + 1}
              </span>
              {removeButton(item, index)}
            </div>
            <SettingsForm
              schema={items}
              form={item.form}
              onChange={(form) => change(item, form)}
              place={placeIn(place, index)}
            />
          </div>
        ) : (
          <SingleItem
            key={item.key}
            schema={items}
            item={item}
            place={placeIn(place, index)}
            label={`${capitalized(itemName)} ${index + 1}`}
            onChange={(form) => change(item, form)}
          >
            {removeButton(item, index)}
          </SingleItem>
        ),
      )}
      <Button
        type="button"
        variant="link"
        className="add-button"
        onClick={() => onChange([...value, newItem(schema, field)])}
      >
        <Plus className="size-4" />
        Add {itemName}
      </Button>
    </div>
  );
}

/** Conditions about a row. Each one is a column and a question about it. */
function RowMatchField({
  setting: { schema, field },
  value,
  onChange,
  place,
  control,
}: FieldProps<ListItem[]>) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      {...control}
      aria-label={schema.title}
      className="space-y-3"
    >
      {value.map((item, index) => (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
        <div
          key={item.key}
          role="group"
          aria-label={`Condition ${index + 1}`}
          className="space-y-3"
        >
          {index > 0 ? (
            <div className="flex items-center gap-3 font-semibold text-muted-foreground text-xs before:flex-1 before:border-border before:border-t after:flex-1 after:border-border after:border-t">
              AND
            </div>
          ) : null}
          <SettingsForm
            remove={
              value.length > Number(schema.minItems ?? 0) ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="mt-1 size-8"
                  onClick={() => onChange(value.filter((one) => one !== item))}
                  aria-label={`Remove condition ${index + 1}`}
                >
                  <X />
                </Button>
              ) : null
            }
            schema={schema.items ?? {}}
            form={item.form}
            onChange={(form) =>
              onChange(
                value.map((one) => (one === item ? { ...item, form } : one)),
              )
            }
            place={placeIn(place, index)}
          />
        </div>
      ))}
      <Button
        type="button"
        variant="link"
        className="add-button"
        onClick={() => onChange([...value, newItem(schema, field)])}
      >
        <Plus className="size-4" />
        Add condition
      </Button>
    </div>
  );
}

/** An item that is a single field, such as the name of a field of the body. */
function SingleItem({
  schema,
  item,
  place,
  label,
  onChange,
  children,
}: {
  schema: DescribedSchema;
  item: ListItem;
  place: string;
  label: string;
  onChange: (form: Form) => void;
  children: ReactNode;
}) {
  const id = useId();
  const messages = useProblems(place);
  const [setting] = settingsOf(schema);
  if (!setting) return null;
  const Field = FIELDS[setting.field.kind];
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <Label id={`${id}-label`} htmlFor={id} className="sr-only">
          {label}
        </Label>
        <div className="min-w-0 flex-1">
          <Field
            setting={setting}
            place={place}
            value={item.form.values[ITSELF] ?? ""}
            onChange={(value) =>
              onChange({ ...item.form, values: { [ITSELF]: value } })
            }
            values={null}
            control={{
              id,
              "aria-invalid": messages.length > 0,
              "aria-describedby":
                messages.length > 0 ? `${id}-messages` : undefined,
            }}
          />
        </div>
        {children}
      </div>
      <Messages id={`${id}-messages`} messages={messages} />
    </div>
  );
}

const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);
