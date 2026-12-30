import type { Json, JsonObject } from "@z8x/core/contracts";
import type { DescribedSchema, SeenTab } from "@z8x/core/node-format";
import { settingsOf } from "../form";

/** The settings that hold the spreadsheet, the tab and what was seen in it. */
export interface TableSettings {
  file: string;
  tab: string;
  seen: string;
}

export function tableSettingsOf(schema: DescribedSchema): TableSettings | null {
  for (const { name, field } of settingsOf(schema)) {
    if (field.kind !== "google-sheet") continue;
    return { file: name, tab: field.tabSetting, seen: field.seenSetting };
  }
  return null;
}

export const seenIn = (saved: Json | undefined): SeenTab | null =>
  (saved as (JsonObject & SeenTab) | null | undefined) ?? null;
