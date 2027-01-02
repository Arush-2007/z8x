import type { FoundForm, Json, JsonObject } from "@z8x/core/contracts";
import type { DescribedSchema, SeenForm } from "@z8x/core/node-format";
import { settingsOf } from "../form";

/** The settings that hold the form, and what was seen of it. */
export interface FormSettings {
  file: string;
  seen: string;
}

export function formSettingsOf(schema: DescribedSchema): FormSettings | null {
  for (const { name, field } of settingsOf(schema)) {
    if (field.kind === "google-form") {
      return { file: name, seen: field.seenSetting };
    }
  }
  return null;
}

export const seenFormIn = (saved: Json | undefined): SeenForm | null =>
  (saved as (JsonObject & SeenForm) | null | undefined) ?? null;

/** What is known of a form after another look at it. */
export function seenAfter(
  before: SeenForm | null,
  { name, questions }: FoundForm,
  connectionId: string,
): SeenForm {
  const ids = new Set(questions.map(({ id }) => id));
  const gone = (before?.questions ?? []).filter(({ id }) => !ids.has(id));
  return {
    form: name,
    questions: [
      ...questions,
      ...gone.map(({ id, title }) => ({ id, title, isGone: true as const })),
    ],
    connectionId,
  };
}
