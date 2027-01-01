import type { Json, JsonObject } from "@z8x/core/contracts";
import type { DescribedSchema, SeenTab } from "@z8x/core/node-format";
import { settingsOf } from "../form";

/** The settings that hold the spreadsheet, the tab, its heading row and what was seen. */
export interface TableSettings {
  file: string;
  tab: string;
  headingRow: string;
  seen: string;
}

export function tableSettingsOf(schema: DescribedSchema): TableSettings | null {
  for (const { name, field } of settingsOf(schema)) {
    if (field.kind !== "google-sheet") continue;
    return {
      file: name,
      tab: field.tabSetting,
      headingRow: field.headingSetting,
      seen: field.seenSetting,
    };
  }
  return null;
}

export const seenIn = (saved: Json | undefined): SeenTab | null =>
  (saved as (JsonObject & SeenTab) | null | undefined) ?? null;
