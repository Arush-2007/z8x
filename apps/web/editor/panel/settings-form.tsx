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
import { Help } from "./help";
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

/** The setting that holds what a formula or code uses, in every node with one. */
const VALUES = "values";

/** Every setting that a schema describes, for a node or for one item of a list. */
export function SettingsForm({
  schema,
  form,
  onChange,
  place = "",
  isQuestion = isComparison(schema),
  optionsOnly = false,
  remove,
}: {
  schema: DescribedSchema;
  form: Form;
  onChange: (form: Form, changed: string) => void;
  /** Where these settings are, such as `cases.0`. */
  place?: string;
  /** Shows them beside each other and without labels, as one question. */
  isQuestion?: boolean;
  optionsOnly?: boolean;
  remove?: ReactNode;
}) {
  const shown = shownSettings(schema, form);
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

  const show = (setting: Setting, isSmall: boolean) => (
    <SettingField
      key={setting.name}
      setting={setting}
      place={placeIn(place, setting.name)}
      value={form.values[setting.name] ?? ""}
      onChange={(value) => change({ [setting.name]: value }, setting.name)}
      isSmall={isSmall}
      isLabelHidden={isQuestion && !isSmall && setting.name !== "name"}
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

  const settings = shown.filter((s) => s !== valuesSetting);
  if (!isQuestion)
    return settings
      .filter((s) => Boolean(s.field.group) === optionsOnly)
      .map((s) => show(s, false));
  const options = settings.filter((s) => s.field.group);
  return (
    <>
      {settings.filter((s) => s.name === "name").map((s) => show(s, false))}
      <Question
        places={options.map((s) => placeIn(place, s.name))}
        changed={options.some((s) => isChanged(s, form.values[s.name]))}
        options={options.map((s) => show(s, true))}
        remove={remove}
      >
        {settings
          .filter((s) => !s.field.group && s.name !== "name")
          .map((s) => show(s, false))}
      </Question>
    </>
  );
}

export function isComparison(schema: DescribedSchema) {
  return (
    schema.properties?.operator?.field?.kind === "choice" &&
    !!schema.properties.compareTo
  );
}

function Question({
  places,
  changed,
  children,
  options,
  remove,
}: {
  places: string[];
  changed: boolean;
  children: ReactNode;
  options: ReactNode;
  remove: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  const { problems } = usePanel();
  const open = opened || places.some((place) => problems.has(place));
  return (
    <div className="question">
      <div className="question-line">
        <div className="question-fields">{children}</div>
        {places.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="relative mt-1 size-8"
            aria-label="Comparison options"
            aria-expanded={open}
            onClick={() => setOpened(!open)}
          >
            <Ellipsis />
            {changed ? (
              <span className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
            ) : null}
          </Button>
        ) : null}
        {remove}
      </div>
      {places.length > 0 && open ? (
        <div className="mt-4 space-y-4 border-t pt-4">{options}</div>
      ) : null}
    </div>
  );
}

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
  isSmall,
  isLabelHidden,
  values,
}: Omit<FieldProps, "control"> & {
  isLabelHidden: boolean;
  values: (NonNullable<ProgramProps["values"]> & { place: string }) | null;
}) {
  const id = useId();
  const { title, description } = setting.schema;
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
  const help = description?.replaceAll("{ } button", "+ Field button");

  // The items of such a list say what they are: “Case 1”.
  const isGroupList =
    kind === "list" && setting.schema.items?.properties !== undefined;
  const label =
    WITHOUT_LABEL.includes(kind) || isGroupList ? null : (
      <Label
        id={id + "-label"}
        htmlFor={id}
        data-error={messages.length > 0}
        className={cn(
          "data-[error=true]:text-destructive",
          "text-muted-foreground font-normal text-[13px]",
          isLabelHidden && "sr-only",
        )}
      >
        {title}
      </Label>
    );
  const field = (
    <Field
      setting={setting}
      place={place}
      value={value}
      onChange={onChange}
      isSmall={isSmall}
      values={values}
      control={{
        id,
        "aria-invalid": messages.length > 0,
        "aria-describedby":
          [help && `${id}-help`, messages.length > 0 && `${id}-messages`]
            .filter(Boolean)
            .join(" ") || undefined,
      }}
    />
  );
  return (
    <Help
      id={id + "-help"}
      text={help}
      className={cn(
        "setting grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5",
        kind === "yes-no" && "step-toggle",
        isProgram(kind) && "gap-4",
      )}
    >
      {label}
      {field}
      <Messages id={id + "-messages"} messages={shownBelow} />
    </Help>
  );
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
        variant="outline"
        size={isGroups ? "default" : "sm"}
        className="w-full"
        onClick={() => onChange([...value, newItem(schema, field)])}
      >
        <Plus className={cn("size-4", isGroups && "mr-2")} />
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
            <div className="flex items-center gap-3 font-semibold text-muted-foreground text-xs before:flex-1 before:border-t after:flex-1 after:border-t">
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
                  aria-label={"Remove condition " + (index + 1)}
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
            isQuestion
          />
        </div>
      ))}
      <Button
        type="button"
        variant="ghost"
        className="px-0 text-primary"
        size="sm"
        onClick={() => onChange([...value, newItem(schema, field)])}
      >
        <Plus className="mr-1.5 size-3.5" />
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
        <Label id={id + "-label"} htmlFor={id} className="sr-only">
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
            isSmall={false}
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
