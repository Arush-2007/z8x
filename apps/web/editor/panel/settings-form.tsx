"use client";

import { findColumn } from "@z8x/core/columns";
import type { DescribedSchema } from "@z8x/core/node-format";
import { ChevronRight, Plus, Trash2 } from "lucide-react";
import { type ComponentType, type ReactNode, useId, useState } from "react";
import { LongText } from "../../components/long-text";
import { Button } from "../../components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { Label } from "../../components/ui/label";
import { cn } from "../../lib/utils";
import { ChoicesField } from "./fields/choices-field";
import { DateField } from "./fields/date-field";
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
import { wordsIn } from "./fields/words";
import { WordsField } from "./fields/words-field";
import {
  asAsked,
  type Form,
  type FormValue,
  ITSELF,
  isUnused,
  type ListItem,
  newItem,
  placeIn,
  type Row,
  type Setting,
  saveForm,
  settingsOf,
  shownSettings,
} from "./form";
import { BadgeIcon } from "./list/badge-icon";
import { AddButton, EmptyList, ListHeader } from "./list/list-header";
import { PagesField } from "./list/pages-field";
import { capitalized } from "./list/summary";
import { TryIt } from "./list/try-it";
import { Messages, ProblemLine } from "./message";
import { usePanel, useProblems, WithoutReferences } from "./panel-context";
import { ColourField } from "./rules/colour-field";
import { ColourRulesField } from "./rules/colour-rules-field";
import { SheetFormulaField } from "./rules/formula-field";
import { ColumnListField, TakenColumns } from "./sheet/column-list-field";
import { SheetColumnsField } from "./sheet/sheet-columns-field";
import { useSheet } from "./sheet/sheet-context";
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
  words: WordsField,
  date: DateField,
  "long-text": LongTextField,
  number: NumberField,
  "yes-no": YesNoField,
  "name-and-value": NameAndValueField,
  choice: ChoiceField,
  choices: ChoicesField,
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
  colour: ColourField,
  "sheet-formula": SheetFormulaField,
  "colour-rules": ColourRulesField,
  // Each takes the kind of value that `form.ts` makes for it.
} satisfies Record<Kind, unknown> as unknown as Record<
  Kind,
  ComponentType<FieldProps & Pick<ProgramProps, "values">>
>;

/** These have labels of their own, or need none. */
const WITHOUT_LABEL: Kind[] = [
  "formula",
  "code",
  "schedule",
  "sheet-formula",
  "colour-rules",
];
/** These show their messages or their help text in a place of their own. */
const WITH_OWN_MESSAGES: Kind[] = ["formula"];
const WITH_OWN_HELP: Kind[] = ["schedule"];
/** These get a row of their own when others stand beside each other. */
const NEEDS_ROOM: Kind[] = ["words", "date"];

/** The setting that holds what a formula or code uses, in every node with one. */
const VALUES = "values";

/** Every setting that a schema describes, for a node or for one item of a list. */
export function SettingsForm({
  schema,
  form,
  onChange,
  place = "",
  question,
}: {
  schema: DescribedSchema;
  form: Form;
  onChange: (form: Form, changed: string) => void;
  /** Where these settings are, such as `cases.0`. */
  place?: string;
  /**
   * Shows them beside each other and without labels, as one question. The note is
   * below them, and the button beside what is folded.
   */
  question?: { note: ReactNode; button: ReactNode };
}) {
  const shown = untilTab(shownSettings(schema, form), form).map((setting) =>
    asAsked(setting, form),
  );
  const program = shown.find(({ field }) => isProgram(field.kind));
  // Shown together with the formula or code that uses them.
  const valuesSetting =
    program &&
    shown.find(
      ({ name, field }) => name === VALUES && field.kind === "name-and-value",
    );
  const groups = new Set<string>();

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
      isInRow={question !== undefined && !isSmall}
      isOff={isUnused(setting, form)}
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

  const showPart = (setting: Setting) => {
    if (setting === valuesSetting) return null;
    const { group } = setting.field;
    if (!group) return show(setting, false);
    // The whole group is shown in the place of its first setting.
    if (groups.has(group)) return null;
    groups.add(group);
    const members = shown.filter(({ field }) => field.group === group);
    // Two beside each other have room for fields of the usual size.
    const isWide = members.every(({ field }) => field.isHalf);
    return (
      <Group
        key={group}
        title={group}
        isWide={isWide}
        places={members.map(({ name }) => placeIn(place, name))}
        summary={members
          .filter((member) => isChanged(member, form.values[member.name]))
          .map(({ schema: { title } }) => title)
          .join(" · ")}
      >
        {isWide
          ? inPairs(members, (member) => show(member, false), group)
          : members.map((member) => show(member, true))}
      </Group>
    );
  };
  if (!question) return inPairs(shown, showPart);
  const parts = shown.map(showPart);
  const isInGroup = (index: number) => shown[index]?.field.group !== undefined;
  const fields = parts.filter((_, index) => !isInGroup(index));
  const inOneRow = shown.filter(
    ({ field }) => !field.group && !NEEDS_ROOM.includes(field.kind),
  );
  return (
    <>
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] items-start gap-2",
          inOneRow.length > 2
            ? "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)]"
            : "sm:grid-cols-2",
        )}
      >
        {fields}
      </div>
      {question.note}
      <div className="flex items-start justify-end gap-2">
        <div className="min-w-0 flex-1">
          {parts.filter((_, index) => isInGroup(index))}
        </div>
        {question.button}
      </div>
    </>
  );
}

/**
 * Puts two that are half as wide beside each other.
 *
 * @param group only those in it. Others are shown in the place of their group
 */
function inPairs(
  settings: Setting[],
  show: (setting: Setting) => ReactNode,
  group?: string,
): ReactNode[] {
  const parts: ReactNode[] = [];
  let half: Setting | null = null;
  for (const setting of settings) {
    const isHalf = setting.field.isHalf && setting.field.group === group;
    if (half && isHalf) {
      parts.pop();
      parts.push(
        <div
          key={half.name}
          className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-3 gap-y-4 sm:grid-cols-2"
        >
          {show(half)}
          {show(setting)}
        </div>,
      );
      half = null;
    } else {
      parts.push(show(setting));
      half = isHalf ? setting : null;
    }
  }
  return parts;
}

/**
 * What comes after a tab is about its columns, so the tab is chosen first. The
 * rules of a tab say so themselves.
 */
function untilTab(shown: Setting[], form: Form): Setting[] {
  const at = shown.findIndex(({ field }) => field.kind === "sheet-tab");
  const tab = shown[at];
  return tab && form.values[tab.name] === ""
    ? shown.filter(
        ({ field }, index) => index <= at || field.kind === "colour-rules",
      )
    : shown;
}

const isProgram = (kind: Kind) => kind === "formula" || kind === "code";

/** Whether a folded setting has anything in it that a person may want to know. */
function isChanged({ schema }: Setting, value: FormValue | undefined) {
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
  isInRow,
  isOff,
  values,
}: Omit<FieldProps, "control" | "isNarrow"> & {
  /** Beside other fields, which say together what each of them is. */
  isInRow: boolean;
  /** Nothing uses it now, so it cannot be changed. */
  isOff: boolean;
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
  const help = WITH_OWN_HELP.includes(kind) ? undefined : description;

  // The items of such a list say what they are: “Case 1”.
  const isGroupList =
    kind === "list" && setting.schema.items?.properties !== undefined;
  const label =
    WITHOUT_LABEL.includes(kind) || isGroupList ? null : (
      <Label
        htmlFor={id}
        data-error={messages.length > 0}
        className={cn(
          "data-[error=true]:text-destructive",
          isSmall && "font-normal text-xs",
          isInRow && "sr-only",
        )}
      >
        {title}
      </Label>
    );
  const control = (
    <Field
      setting={setting}
      place={place}
      value={value}
      onChange={onChange}
      isSmall={isSmall}
      isNarrow={isInRow}
      values={values}
      control={{
        id,
        "aria-invalid": messages.length > 0,
        "aria-describedby":
          [help && `${id}-help`, messages.length > 0 && `${id}-messages`]
            .filter(Boolean)
            .join(" ") || undefined,
        ...(isOff && { disabled: true }),
      }}
    />
  );
  const field = setting.field.isPlain ? (
    <WithoutReferences>{control}</WithoutReferences>
  ) : (
    control
  );
  const texts = (
    <>
      {help ? (
        <p
          id={`${id}-help`}
          className={cn(
            "text-muted-foreground",
            isSmall ? "text-[11px]" : "text-sm",
          )}
        >
          {help}
        </p>
      ) : null}
      <Messages id={`${id}-messages`} messages={shownBelow} />
    </>
  );

  const beside =
    kind === "row-match"
      ? "All conditions must match"
      : kind === "words"
        ? countOf(wordsIn(String(value)))
        : null;

  if (kind === "yes-no" && !isSmall) {
    return (
      <div
        data-place={place}
        className="flex items-start justify-between gap-4 rounded-md border p-3"
      >
        <div className="space-y-1">
          {label}
          {texts}
        </div>
        {field}
      </div>
    );
  }
  if (isSmall && ["yes-no", "text", "number"].includes(kind)) {
    return (
      <div data-place={place} className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          {label}
          <div className="shrink-0">{field}</div>
        </div>
        {texts}
      </div>
    );
  }
  return (
    <div
      data-place={place}
      className={cn(
        "grid grid-cols-[minmax(0,1fr)] gap-2",
        isProgram(kind) && "gap-4",
        isInRow && NEEDS_ROOM.includes(kind) && "sm:col-span-full",
        kind === "sheet-tab" &&
          value !== "" &&
          "not-last:border-b not-last:pb-4",
      )}
    >
      {beside && !isInRow ? (
        <div className="flex items-baseline justify-between gap-3">
          {label}
          <span className="shrink-0 text-muted-foreground text-xs">
            {beside}
          </span>
        </div>
      ) : (
        label
      )}
      {field}
      {texts}
    </div>
  );
}

const countOf = ({ length }: string[]) =>
  length === 1 ? "1 option" : `${length} options`;

/** Settings that start folded, such as “Restraints”. */
function Group({
  title,
  isWide,
  places,
  summary,
  children,
}: {
  title: string;
  /** Its fields are as large as those around it, and it has no box. */
  isWide: boolean;
  places: string[];
  summary: string;
  children: ReactNode;
}) {
  const [isOpened, setIsOpened] = useState(false);
  const { problems } = usePanel();
  const hasProblems = [...problems.keys()].some((problem) =>
    places.some(
      (place) => problem === place || problem?.startsWith(`${place}.`),
    ),
  );
  // A message must never stay folded away.
  const isOpen = isOpened || hasProblems;
  if (isWide) {
    return (
      <Collapsible open={isOpen} onOpenChange={setIsOpened}>
        <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-3 border-y py-3 text-left font-medium text-sm outline-none transition-colors hover:text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <span className="min-w-0">
            {title}
            {!isOpen && summary ? (
              <span className="ml-2 font-normal text-muted-foreground text-xs">
                {summary}
              </span>
            ) : null}
          </span>
          <ChevronRight
            aria-hidden
            className={cn(
              "size-4 shrink-0 transition-transform",
              isOpen ? "-rotate-90" : "rotate-90",
            )}
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-4 pt-4">
          {children}
        </CollapsibleContent>
      </Collapsible>
    );
  }
  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpened}>
      <div className="relative flex items-center gap-1.5 py-1 text-muted-foreground text-xs">
        {/* A click anywhere on the line opens it, except on the dots. */}
        <CollapsibleTrigger className="flex shrink-0 items-center gap-1.5 rounded-sm text-left font-medium transition-colors after:absolute after:inset-0 hover:text-foreground">
          <ChevronRight
            className={cn(
              "size-3.5 shrink-0 transition-transform",
              isOpen && "rotate-90",
            )}
          />
          {title}
        </CollapsibleTrigger>
        {!isOpen && summary ? (
          <LongText
            label="Changed settings"
            whole={summary}
            className="text-muted-foreground/70"
          >
            → {summary}
          </LongText>
        ) : null}
      </div>
      <CollapsibleContent className="pt-1.5">
        <div className="space-y-2.5 rounded-md border bg-muted/30 p-3">
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Repeats the fields of one item, such as a case of Switch. */
function ListField(props: FieldProps<ListItem[]>) {
  const { setting, value, onChange, place, isSmall, control } = props;
  const { schema, field } = setting;
  const items = schema.items ?? {};
  const itemName = field.kind === "list" ? field.itemName : "";
  const least = Number(schema.minItems ?? 0);
  const canRemove = value.length > least;
  const removeButton = (item: ListItem, index: number) =>
    canRemove ? (
      <Button
        type="button"
        variant="ghost"
        size="icon-lg"
        className="text-muted-foreground"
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
  const columns = useSheet().seen?.columns ?? [];
  // Without the names, a person can still type them.
  if (items.field?.kind === "sheet-column" && columns.length > 0) {
    return (
      <ColumnListField
        setting={setting}
        columns={columns}
        value={value}
        onChange={onChange}
        place={place}
        isSmall={isSmall}
        control={control}
      />
    );
  }

  if (field.kind === "list" && field.pages) {
    return <PagesField {...props} options={field} />;
  }
  if (field.kind === "list" && field.empty) {
    const { empty } = field;
    const add = (
      <AddButton
        itemName={itemName}
        onClick={() => onChange([...value, newItem(schema, field)])}
      />
    );
    return (
      // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
      <div
        role="group"
        {...control}
        aria-label={schema.title}
        className="space-y-3 border-t pt-5"
      >
        <ListHeader title={schema.title} count={value.length}>
          {value.length > 0 ? add : null}
        </ListHeader>
        {value.length === 0 ? (
          <EmptyList
            title={`No ${schema.title?.toLowerCase()} yet`}
            text={empty.text}
            picture={<BadgeIcon name={empty.icon} isLarge />}
          >
            {add}
          </EmptyList>
        ) : null}
        {value.map((item, index) => (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
          <div
            key={item.key}
            role="group"
            aria-label={`${capitalized(itemName)} ${index + 1}`}
            className="relative space-y-4 rounded-lg border p-4"
          >
            <div className="absolute top-1.5 right-2">
              {removeButton(item, index)}
            </div>
            <TakenColumns
              value={value.flatMap((other) =>
                other === item ? [] : other.form,
              )}
            >
              <SettingsForm
                schema={items}
                form={item.form}
                onChange={(form) => change(item, form)}
                place={placeIn(place, index)}
              />
            </TakenColumns>
          </div>
        ))}
        <TryIt
          setting={setting}
          items={value.map(({ key, form }, index) => ({
            key,
            label: `Example ${index + 1}`,
            item: saveForm(items, form, (name) => name),
          }))}
        />
      </div>
    );
  }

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
          <div key={item.key} className="space-y-4 rounded-lg border p-4">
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
  const items = schema.items ?? {};
  const columns = useSheet().seen?.columns ?? [];
  const { problems } = usePanel();
  const about = settingsOf(items).find(
    ({ field }) => field.kind === "sheet-column",
  );
  /** The name of a column that the tab no longer has. */
  const missingIn = (item: ListItem, index: number) => {
    if (!about || columns.length === 0) return null;
    // Saving has said it already, in the same place.
    if (problems.has(placeIn(placeIn(place, index), about.name))) return null;
    const name = String(item.form.values[about.name] ?? "").trim();
    return name === "" || findColumn(columns, name) !== -1 ? null : name;
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      role="group"
      {...control}
      aria-label={schema.title}
      className="space-y-2.5"
    >
      {value.map((item, index) => {
        const missing = missingIn(item, index);
        return (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
          <div
            key={item.key}
            role="group"
            aria-label={`Condition ${index + 1}`}
            className="space-y-2 rounded-lg border p-3 pb-1.5"
          >
            <SettingsForm
              schema={items}
              form={item.form}
              onChange={(form) =>
                onChange(
                  value.map((one) => (one === item ? { ...item, form } : one)),
                )
              }
              place={placeIn(place, index)}
              question={{
                note: missing ? (
                  <ProblemLine>
                    “{missing}” is missing from this tab. Choose its
                    replacement.
                  </ProblemLine>
                ) : null,
                button:
                  value.length > Number(schema.minItems ?? 0) ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="-mt-0.5 text-muted-foreground"
                      onClick={() =>
                        onChange(value.filter((one) => one !== item))
                      }
                      aria-label={`Remove condition ${index + 1}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  ) : null,
              }}
            />
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...value, newItem(schema, field)])}
      >
        <Plus className="size-3.5" />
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
    <div data-place={place} className="space-y-1">
      <div className="flex items-start gap-2">
        <Label htmlFor={id} className="sr-only">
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
