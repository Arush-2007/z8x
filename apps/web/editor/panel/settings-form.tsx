"use client";

import type { DescribedSchema } from "@z8x/core/node-format";
import { ChevronRight, CircleAlert, Ellipsis } from "lucide-react";
import { type ComponentType, type ReactNode, useId, useState } from "react";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import { cn } from "../../lib/utils";
import { BesideProvider, useBeside } from "./beside";
import { warnsOf } from "./conditions";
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
import { StepperField } from "./fields/stepper-field";
import { ColourField, StyleBar } from "./fields/style-fields";
import {
  type Form,
  type FormValue,
  type ListItem,
  placeIn,
  type Row,
  type Setting,
  settingsOf,
  shownSettings,
} from "./form";
import { Help, HelpButton } from "./help";
import { ListField, RowMatchField } from "./lists";
import { Messages } from "./message";
import { usePanel, useProblems } from "./panel-context";
import { HeadingMissing } from "./sheet/heading-missing";
import { SheetColumnsField } from "./sheet/sheet-columns-field";
import {
  GoogleSheetField,
  SheetColumnField,
  SheetTabField,
} from "./sheet/sheet-fields";
import { cardOf, useSide } from "./side-panel";
import { cardInWords } from "./summary";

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
  list: (props: FieldProps<ListItem[]>) => (
    <ListField
      {...props}
      Settings={SettingsForm}
      fieldOf={(kind) => FIELDS[kind]}
    />
  ),
  code: CodeField,
  formula: FormulaField,
  "google-sheet": GoogleSheetField,
  "sheet-tab": SheetTabField,
  "sheet-column": SheetColumnField,
  "sheet-columns": SheetColumnsField,
  "row-match": (props: FieldProps<ListItem[]>) => (
    <RowMatchField {...props} Settings={SettingsForm} />
  ),
  stepper: StepperField,
  "first-number": TextField,
  colour: ColourField,
  /** `StyleBar` shows all of them together. */
  "text-style": () => null,
  // Each takes the kind of value that `form.ts` makes for it.
} satisfies Record<Kind, unknown> as unknown as Record<
  Kind,
  ComponentType<FieldProps & Pick<ProgramProps, "values">>
>;

/** These have labels of their own, or need none. */
const WITHOUT_LABEL: Kind[] = ["formula", "code", "schedule", "sheet-columns"];
/** These show their messages or their help text in a place of their own. */
const WITH_OWN_MESSAGES: Kind[] = ["formula"];
const WITH_OWN_HELP: Kind[] = ["schedule"];

/** The setting that holds what a formula or code uses, in every node with one. */
const VALUES = "values";

/** Which settings of a step are shown in one place: a `card` is one of Options. */
export type Part = "all" | "panel" | "options" | { card: string };

const isIn = (part: Part, { field }: Setting): boolean => {
  if (part === "all") return true;
  // It stands in the title.
  if (field.kind === "choice" && field.look === "title") return false;
  if (typeof part === "object") return field.card === part.card;
  return (field.group !== undefined) === (part === "options");
};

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
  part?: Part;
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
      // The card says it already.
      isInTitle={typeof part === "object" && part.card === setting.schema.title}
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

  const settings = shown.filter(
    (setting) =>
      setting !== valuesSetting &&
      // A question keeps its options below its line.
      (line.length > 0 || isIn(part, setting)),
  );
  const parts =
    line.length > 0
      ? questionOf(settings, { line, show, form, place, remove })
      : inGroups(settings, part).map((group) => {
          const [first] = group;
          if (!first) return null;
          const { name, field } = first;
          if (part === "options" && field.card !== undefined) {
            return (
              <CardLine
                key={name}
                title={field.card}
                settings={group}
                // It has to do with the setting above it, which stands there too.
                isBelow={settings.some(
                  (other) => other.name === field.showWhen?.setting,
                )}
                form={form}
              />
            );
          }
          if (field.kind === "text-style") {
            return (
              <StyleBar
                key={name}
                settings={group}
                values={form.values}
                onChange={(name, isOn) => change({ [name]: isOn }, name)}
              />
            );
          }
          if (group.length === 1) return show(first);
          return (
            <div key={name} className="step-places">
              {group.map(show)}
            </div>
          );
        });
  return (
    <BesideProvider
      value={{
        settings: settingsOf(schema),
        form,
        onChange: (next, changed) => onChange(next, placeIn(place, changed)),
      }}
    >
      {part === "panel" ? (
        <HeadingMissing settings={settings} show={show}>
          {parts}
        </HeadingMissing>
      ) : (
        parts
      )}
    </BesideProvider>
  );
}

/** Settings that share one line, one bar or one card. Most stand alone. */
function inGroups(settings: Setting[], part: Part): Setting[][] {
  const groups: Setting[][] = [];
  for (const setting of settings) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    if (group && last && areTogether(last, setting, part)) group.push(setting);
    else groups.push([setting]);
  }
  return groups;
}

const areTogether = (a: Setting, b: Setting, part: Part): boolean =>
  (part === "options" &&
    a.field.card !== undefined &&
    a.field.card === b.field.card) ||
  (a.field.kind === "google-sheet" && b.name === a.field.tabSetting) ||
  (a.field.kind === b.field.kind &&
    (a.field.kind === "text-style" || a.field.kind === "colour"));

/** One line of Options, which says what is set in its card. */
function CardLine({
  title,
  settings,
  isBelow,
  form,
}: {
  title: string;
  settings: Setting[];
  isBelow: boolean;
  form: Form;
}) {
  const { sources, problems } = usePanel();
  const { open } = useSide();
  const words = cardInWords(settings, form, sources);
  const isWrong = [...problems.keys()].some((place) =>
    settings.some(
      ({ name }) => place === name || place?.startsWith(`${name}.`),
    ),
  );
  return (
    <button
      type="button"
      className="card-line"
      data-below={isBelow}
      data-wrong={isWrong}
      onClick={() => open(cardOf(title))}
    >
      <span className={isBelow ? "sr-only" : undefined}>{title}</span>
      <span className="card-words">{words}</span>
      {isWrong ? (
        <CircleAlert aria-label="Something is wrong here" className="size-4" />
      ) : null}
      <ChevronRight aria-hidden className="size-4 shrink-0" />
    </button>
  );
}

/** A question in one line, with what else is set for it folded below. */
function questionOf(
  settings: Setting[],
  {
    line,
    show,
    form,
    place,
    remove,
  }: {
    line: string[];
    show: (setting: Setting) => ReactNode;
    form: Form;
    place: string;
    remove: ReactNode;
  },
): ReactNode[] {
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
  isInTitle,
  help: helpText,
  values,
}: Omit<FieldProps, "control"> & {
  /** One field of a question. Its label is hidden, and its messages stand below. */
  isInLine: boolean;
  /** The card around it has the same title, so its label is hidden too. */
  isInTitle: boolean;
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
  const hasOwnHelp =
    WITH_OWN_HELP.includes(kind) ||
    (setting.field.kind === "list" && setting.field.inCards);
  const help = hasOwnHelp ? undefined : helpText;
  const { inline, note, warning } = setting.field;
  const beside = useBeside();
  const warnings = [warning, warnsOf(setting, beside)].filter(Boolean);

  // The items of such a list say what they are: “Case 1”.
  const isGroupList =
    setting.field.kind === "list" &&
    setting.schema.items?.properties !== undefined &&
    !setting.field.inLine;
  const label =
    WITHOUT_LABEL.includes(kind) || isGroupList ? null : (
      <Label
        id={`${id}-label`}
        htmlFor={id}
        data-error={messages.length > 0}
        className={cn(
          "data-[error=true]:text-destructive",
          "text-muted-foreground font-normal text-[13px]",
          (isInLine || isInTitle) && "sr-only",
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
        inline && "step-inline",
        `kind-${kind}`,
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
      {note ? <p className="step-note">{note}</p> : null}
      {warnings.map((text) => (
        <p key={text} className="step-warning">
          <CircleAlert aria-hidden className="size-4 shrink-0" />
          {text}
        </p>
      ))}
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
