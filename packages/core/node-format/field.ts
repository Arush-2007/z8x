import type { JsonObject } from "../contracts/json";

/**
 * How one setting looks in the settings panel. The panel is built from the
 * node's `input` schema, so a node never brings a screen of its own. This list of
 * kinds is fixed: a new kind needs one new component in the panel.
 */
export type Field = FieldKind & {
  /** Shown in the empty field. For a list of columns, what choosing none means. */
  placeholder?: string;
  /** Placeholders for some values of another setting, in place of the one above. */
  placeholderWhen?: (ShowWhen & { placeholder: string })[];
  showWhen?: ShowWhen;
  /**
   * Asks in another way for some values of another setting. What is saved stays a
   * text, but it cannot be left empty then.
   */
  kindWhen?: (ShowWhen & { kind: "words" | "date" })[];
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
        /** Several words in one text, with commas between them. */
        | "words"
        /** A day, as `readDate` reads it, or a reference to one. */
        | "date"
        | "long-text"
        | "number"
        | "yes-no"
        /** A record, such as the headers of a web request. */
        | "name-and-value"
        | "code"
        | "formula"
        | "schedule"
        | "time-zone"
        | "json"
        /** One tab of the chosen spreadsheet. */
        | "sheet-tab"
        /** One column of the chosen tab, by name. */
        | "sheet-column"
        /** A record: what goes into each column of the chosen tab. */
        | "sheet-columns"
        /**
         * A list of conditions, which say what must hold for a row. Each has a
         * column, and a question about it as in Condition.
         */
        | "row-match"
        /** `#RRGGBB`, or empty for none. */
        | "colour"
        /**
         * A formula in the language of the app, with the names of columns of the
         * chosen tab in square brackets, such as `[TOTAL] - [PAID] <= 0`.
         */
        | "sheet-formula"
        /**
         * A list of rules that colour rows of the chosen tab. The first that fits
         * a row wins. Each has a page of its own in the panel. An item has at least
         * the settings of `ColourRuleSettings`.
         */
        | "colour-rules";
    }
  | {
      /**
       * While nothing is saved, the panel starts with the schema's default, or
       * else with the first option of the schema.
       */
      kind: "choice";
      /** What people read for each option, in the order they are listed. */
      names: Record<string, string>;
      /** A line below the name of an option in the list, for those that need one. */
      hints?: Record<string, string>;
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
    }
  | {
      /**
       * A spreadsheet that the person picks at Google. The kinds that begin with
       * `sheet-`, and `row-match`, belong to the one that is chosen here. A file
       * of another app can get a kind like this one, and use those as they are.
       */
      kind: "google-sheet";
      /** The setting beside it that holds the tab. */
      tabSetting: string;
      /**
       * The setting beside it that holds a `SeenTab`. The panel fills it in, and
       * never shows it.
       */
      seenSetting: string;
    };

/**
 * What the panel saw when the person chose a tab. It is saved with the settings,
 * so that the panel and the variable picker know the columns without asking the
 * app each time.
 */
export interface SeenTab {
  /** The names, for people. The ids are in settings of their own. */
  spreadsheet: string;
  tab: string;
  /**
   * In the order they stand there. Empty if the tab names none, and null if they
   * were not read, such as before a tab is chosen.
   */
  columns: string[] | null;
  /** The connection of the account that chose it. */
  connectionId: string;
}

/** What the panel shows of each rule in a field of the kind `colour-rules`. */
export interface ColourRuleSettings {
  name: string;
  rows: "matching" | "every" | "heading" | "formula";
  /** Of the kind `row-match`, for `matching`. */
  conditions: { column: string; operator: string; compareTo: string }[];
  /** Of the kind `sheet-formula`, for `formula`. */
  formula: string;
  /** Names of columns. Empty for the whole row. */
  columns: string[];
  background: string;
  textColour: string;
  bold: boolean;
  italic: boolean;
  strikethrough: boolean;
}

/**
 * Shows something only while another setting has one of these values. That one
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
  /**
   * For a record in the output: where the node's settings list the names in it,
   * such as `seen.columns`. The variable picker then offers them before any run.
   */
  namesFrom?: string;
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
  namesFrom?: string;
  properties?: Record<string, DescribedSchema>;
  items?: DescribedSchema;
};
