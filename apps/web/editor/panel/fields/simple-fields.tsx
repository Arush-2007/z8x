"use client";

import { Input } from "../../../components/ui/input";
import { RadioGroup, RadioGroupItem } from "../../../components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { Switch } from "../../../components/ui/switch";
import { Textarea } from "../../../components/ui/textarea";
import { HelpOption } from "../help";
import { usePanel } from "../panel-context";
import { VariableInput, VariableTextarea } from "../picker/variable-input";
import type { FieldProps } from "./field-props";
import { COMMON_TIMEZONES } from "./schedule-presets";

/** Whether the engine fills no references in there, also deep inside a list. */
const useIsNeverFilled = (place: string): boolean =>
  usePanel().neverFilled.includes(place.split(".", 1)[0] ?? "");

export const TextField = ({
  setting,
  value,
  onChange,
  place,
  control,
}: FieldProps<string>) =>
  useIsNeverFilled(place) ? (
    <Input
      {...control}
      value={value}
      placeholder={setting.field.placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  ) : (
    <VariableInput
      {...control}
      placeholder={setting.field.placeholder}
      value={value}
      onChange={onChange}
    />
  );

export const LongTextField = ({
  setting,
  value,
  onChange,
  place,
  control,
}: FieldProps<string>) =>
  useIsNeverFilled(place) ? (
    <Textarea
      {...control}
      value={value}
      placeholder={setting.field.placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  ) : (
    <VariableTextarea
      {...control}
      placeholder={setting.field.placeholder}
      className="min-h-[120px]"
      value={value}
      onChange={onChange}
    />
  );

/** Not a number input, because the number may come from an earlier step. */
export const NumberField = ({
  setting,
  value,
  onChange,
  place,
  control,
}: FieldProps<string>) =>
  useIsNeverFilled(place) ? (
    <Input
      {...control}
      value={value}
      placeholder={setting.field.placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  ) : (
    <VariableInput
      {...control}
      inputMode="decimal"
      placeholder={setting.field.placeholder}
      value={value}
      onChange={onChange}
    />
  );

export const YesNoField = ({
  value,
  onChange,
  control,
}: FieldProps<boolean>) => (
  <Switch {...control} checked={value} onCheckedChange={onChange} />
);

export function ChoiceField({
  setting: { schema, field },
  value,
  onChange,
  control,
}: FieldProps<string>) {
  const names = field.kind === "choice" ? field.names : {};
  if (field.kind === "choice" && field.look === "radio") {
    return (
      <RadioGroup
        {...control}
        aria-labelledby={`${control.id}-label`}
        className="gap-1"
        value={value}
        onValueChange={onChange}
      >
        {Object.entries(names).map(([option, name]) => (
          <label
            key={option}
            htmlFor={`${control.id}-${option}`}
            className="radio-line"
          >
            <RadioGroupItem id={`${control.id}-${option}`} value={option} />
            {name}
          </label>
        ))}
      </RadioGroup>
    );
  }
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger {...control} className="w-full">
        <SelectValue placeholder={`Select ${schema.title?.toLowerCase()}`} />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(names).map(([option, name]) => (
          <HelpOption
            key={option}
            value={option}
            name={name}
            text={field.kind === "choice" ? field.helps?.[option] : undefined}
          />
        ))}
      </SelectContent>
    </Select>
  );
}

/** A select cannot have an empty value, which is how “none chosen” is saved. */
const WORKSPACE = "workspace";

export function TimeZoneField({
  value,
  onChange,
  control,
}: FieldProps<string>) {
  const zones = new Set([...(value ? [value] : []), ...COMMON_TIMEZONES]);
  return (
    <Select
      value={value || WORKSPACE}
      onValueChange={(zone) => onChange(zone === WORKSPACE ? "" : zone)}
    >
      <SelectTrigger {...control} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={WORKSPACE}>The workspace's own</SelectItem>
        {[...zones].map((zone) => (
          <SelectItem key={zone} value={zone}>
            {zone}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
