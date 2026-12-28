"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { Switch } from "../../../components/ui/switch";
import { VariableInput, VariableTextarea } from "../picker/variable-input";
import type { FieldProps } from "./field-props";
import { COMMON_TIMEZONES } from "./schedule-presets";

const SMALL = "h-8 w-40 font-mono text-xs md:text-xs";

export const TextField = ({
  setting,
  value,
  onChange,
  control,
  isSmall,
  isNarrow,
}: FieldProps<string>) => (
  <VariableInput
    {...control}
    button={isSmall ? "small" : isNarrow ? "narrow" : "wide"}
    placeholder={setting.field.placeholder}
    className={isSmall ? SMALL : undefined}
    value={value}
    onChange={onChange}
  />
);

export const LongTextField = ({
  setting,
  value,
  onChange,
  control,
}: FieldProps<string>) => (
  <VariableTextarea
    {...control}
    button="wide"
    placeholder={setting.field.placeholder}
    className={setting.field.isShort ? "min-h-10 resize-none" : "min-h-[120px]"}
    value={value}
    onChange={onChange}
  />
);

/** Not a number input, because the number may come from an earlier step. */
export const NumberField = ({
  setting,
  value,
  onChange,
  control,
  isSmall,
}: FieldProps<string>) => (
  <VariableInput
    {...control}
    inputMode="decimal"
    placeholder={setting.field.placeholder}
    className={isSmall ? SMALL : undefined}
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
  const hints = field.kind === "choice" ? field.hints : undefined;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger {...control} className="w-full">
        <SelectValue placeholder={`Select ${schema.title?.toLowerCase()}`} />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(names).map(([option, name]) => (
          <SelectItem key={option} value={option} hint={hints?.[option]}>
            {name}
          </SelectItem>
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
