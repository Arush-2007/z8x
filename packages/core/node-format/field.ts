import type { JsonObject } from "../contracts/json";

/**
 * How one setting looks in the settings panel. The panel is built from the
 * node's `input` schema, so a node never brings a screen of its own. This list of
 * kinds is fixed: a new kind needs one new component in the panel.
 */
export type Field = FieldKind & {
  /** Shown in the empty field. */
  placeholder?: string;
  showWhen?: ShowWhen;
  /**
   * A heading that starts folded, such as “Restraints”. Settings with the same
   * heading are shown together, in the place of the first one.
   */
  group?: string;
};

type FieldKind =
  | {
      kind:
        | "text"
        | "long-text"
        | "number"
        | "yes-no"
        /** A record, such as the headers of a web request. */
        | "name-and-value"
        | "code"
        | "formula"
        | "schedule"
        | "time-zone"
        | "json";
    }
  | {
      /**
       * While nothing is saved, the panel starts with the schema's default, or
       * else with the first option of the schema.
       */
      kind: "choice";
      /** What people read for each option, in the order they are listed. */
      names: Record<string, string>;
    }
  | {
      /**
       * Repeats what the items of the schema describe: one field, or a group of
       * settings such as a case of Switch.
       */
      kind: "list";
      /** What one of them is called, for “Case 1” and “Add case”. */
      itemName: string;
      /**
       * A setting of each item that holds its permanent id. The panel makes the
       * id when it adds an item, and never shows it.
       */
      idSetting?: string;
    };

/**
 * Shows a setting only while another one has one of these values. The other one
 * is beside it: in the same item, for a setting of a list.
 */
export interface ShowWhen {
  setting: string;
  values: (string | number | boolean)[];
}

/** What `.meta()` holds for a setting, or for a field of the output. */
export type Shown = {
  title: string;
  /** The help text below it. */
  description?: string;
  /** Every setting has one. A field of the output has none. */
  field?: Field;
};

/**
 * Use it as `.meta(shown({ title: "Field", field: { kind: "text" } }))`. Zod
 * itself takes any key there. This makes a wrong one a type error.
 */
export const shown = (texts: Shown): Shown => texts;

/** A JSON Schema as Zod writes it, together with what `.meta()` held. */
export type DescribedSchema = JsonObject & {
  title?: string;
  description?: string;
  field?: Field;
  properties?: Record<string, DescribedSchema>;
  items?: DescribedSchema;
};
