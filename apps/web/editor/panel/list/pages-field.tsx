"use client";

import type { JsonObject } from "@z8x/core/contracts";
import type { Field } from "@z8x/core/node-format";
import type { FieldProps } from "../fields/field-props";
import { type ListItem, saveForm } from "../form";
import { SettingsForm } from "../settings-form";
import { BadgeIcon } from "./badge-icon";
import { ItemPages } from "./item-pages";
import { summaryOf } from "./summary";
import { TryIt } from "./try-it";

export type ListOptions = Extract<Field, { kind: "list" }>;

/** A list whose items have too many settings to stand below each other. */
export function PagesField({
  options,
  ...props
}: FieldProps<ListItem[]> & { options: ListOptions }) {
  const { value, setting } = props;
  const { itemName, empty, pages } = options;
  const { items = {}, title = "" } = setting.schema;

  const saved = value.map(({ form }) => saveForm(items, form, (name) => name));
  return (
    <ItemPages
      field={props}
      itemName={itemName}
      lines={saved.map((item) => ({
        title: String(item.name ?? "").trim() || `Unnamed ${itemName}`,
        summary: summaryOf(item, items) || "As written",
        picture: (
          <BadgeIcon name={pages?.icons[String(item[pages.setting] ?? "")]} />
        ),
      }))}
      empty={{
        title: `No ${title.toLowerCase()} yet`,
        text: empty?.text ?? "",
        picture: <BadgeIcon name={empty?.icon} isLarge />,
      }}
      deleteNote="Later steps that use it will find it empty."
      page={({ form, place, onChange }) => {
        const item: JsonObject = saveForm(items, form, (name) => name);
        return (
          <>
            <SettingsForm
              schema={items}
              form={form}
              onChange={onChange}
              place={place}
            />
            <TryIt
              setting={setting}
              items={[{ key: "", label: "Example", item }]}
            />
          </>
        );
      }}
    />
  );
}
