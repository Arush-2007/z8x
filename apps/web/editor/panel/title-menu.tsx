"use client";

import type { DescribedSchema, Field } from "@z8x/core/node-format";
import { PaintRoller, Pencil, Plus, Search, Sigma, Trash2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "../../components/ui/select";
import { type Form, type Setting, settingsOf } from "./form";

type TitleField = Extract<Field, { kind: "choice" }>;
type Icon = NonNullable<TitleField["icons"]>[string];

const ICONS: Record<Icon, typeof Plus> = {
  add: Plus,
  find: Search,
  edit: Pencil,
  delete: Trash2,
  format: PaintRoller,
  calculate: Sigma,
};

type TitleSetting = Setting & { field: TitleField };

/** The setting that decides what the step does, and so stands in its title. */
export const titleSettingOf = (
  schema: DescribedSchema,
): TitleSetting | undefined =>
  settingsOf(schema).find(
    (setting): setting is TitleSetting =>
      setting.field.kind === "choice" && setting.field.look === "title",
  );

/** The title of the panel as a menu, for a node that does one of several things. */
export function TitleMenu({
  setting: { name, schema, field },
  form,
  onChange,
}: {
  setting: TitleSetting;
  form: Form;
  onChange: (form: Form, changed: string) => void;
}) {
  const value = String(form.values[name]);
  return (
    <Select
      value={value}
      onValueChange={(option) =>
        onChange({ ...form, values: { ...form.values, [name]: option } }, name)
      }
    >
      <SelectTrigger aria-label={schema.title} className="title-menu">
        {field.names[value] ?? value}
      </SelectTrigger>
      <SelectContent align="start" className="w-56">
        {Object.entries(field.names).map(([option, title]) => {
          const icon = field.icons?.[option];
          const Icon = icon && ICONS[icon];
          return (
            <SelectItem
              key={option}
              value={option}
              className="py-2.5 data-[state=checked]:bg-primary/10 data-[state=checked]:font-semibold data-[state=checked]:text-primary data-[state=checked]:[&_svg]:text-primary"
            >
              {Icon ? <Icon className="mr-1" /> : null}
              {title}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
