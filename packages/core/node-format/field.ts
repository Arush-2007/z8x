import type { JsonObject } from "../contracts/json";
import type { FormQuestion } from "../contracts/table-store";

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
   * More help text for some values of another setting beside it, such as how to
   * write a date once the person compares with one.
   */
  helpWhen?: { setting: string; texts: Record<string, string> };
  /**
   * It stands in “Options”, beside the panel. In a question, it stands folded
   * below the line.
   */
  group?: string;
  /**
   * For a setting in “Options”. All settings with the same title are one line
   * there, which says what is set and opens a card of their own.
   */
  card?: string;
  /** The title stands before the setting, not above it. */
  inline?: boolean;
  /** A short text that is always visible below it. */
  note?: string;
  /** The same for what a person should know before they save. */
  warning?: string;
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
        | "json"
        /** One tab of the chosen spreadsheet. */
        | "sheet-tab"
        /** A whole number from the schema's least to its most, with − and +. */
        | "stepper"
        /** Where a row of numbers begins, such as `0001`. Shows what follows. */
        | "first-number";
    }
  | {
      /** One column of the chosen tab, by name. */
      kind: "sheet-column";
      /** What people read for no column, if that is a choice too. */
      none?: string;
    }
  | {
      /** `#FCE8B2`, or empty for none. Two that follow each other share a line. */
      kind: "colour";
      of: "text" | "background";
    }
  | {
      /** A yes or no. Those that follow each other stand in one bar. */
      kind: "text-style";
      style: "bold" | "italic" | "underline" | "strikethrough" | "capitals";
    }
  | {
      /**
       * A list of conditions, which say what must hold for a row. Each has a
       * column, and a question about it as in Condition.
       */
      kind: "row-match";
      /**
       * Warns while the rows that the setting beside it writes would hold too.
       * `setting` is one of the kind `sheet-columns`.
       */
      warnIfWritten?: { setting: string; when: ShowWhen; text: string };
    }
  | {
      /** A record: what goes into each column of the chosen tab. */
      kind: "sheet-columns";
      /**
       * While this holds, it has only the columns that a person adds, and this
       * title. Otherwise it lists every column of the tab.
       */
      someOnly?: ShowWhen & { title: string };
      /**
       * The setting beside it that lists columns which the step numbers by
       * itself. Its items have a setting of the kind `sheet-column`.
       */
      numberedSetting?: string;
      /**
       * The setting beside it that holds the names of columns which the step adds
       * to the tab. The panel fills it in here, so it has no field of its own.
       */
      newSetting?: string;
    }
  | {
      /**
       * While nothing is saved, the panel starts with the schema's default, or
       * else with the first option of the schema.
       */
      kind: "choice";
      /** What people read for each option, in the order they are listed. */
      names: Record<string, string>;
      helps?: Record<string, string>;
      /**
       * `title`: a menu in the title of the panel, for the setting that decides
       * what the step does. `radio`: all options stand below each other.
       */
      look?: "title" | "radio";
      /** For `title`: the picture before each option. */
      icons?: Record<
        string,
        "add" | "find" | "edit" | "delete" | "format" | "calculate"
      >;
      /** What a line that sums up the settings says for an option. */
      short?: Record<string, string>;
      /**
       * For a list with `inCards`: what a cell looks like with each option, such as
       * `₹12,500`. `{unit}` stands for the example of the setting `unit` beside it.
       */
      examples?: Record<string, string>;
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
      /**
       * The settings of an item stand beside each other, without “Case 1”. Leave
       * out their titles where the values say enough.
       */
      inLine?: boolean | "without-titles";
      /**
       * Each item is one line that says what is set, with an example of its look.
       * It opens in a card beside the panel.
       */
      inCards?: boolean;
      /** With `inCards`: the order counts, so a person can change it. */
      isOrdered?: boolean;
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
      /** The setting beside it that holds the row with the column names. */
      headingSetting: string;
      /**
       * The setting beside it that holds a `SeenTab`. The panel fills it in, and
       * never shows it.
       */
      seenSetting: string;
    }
  | {
      /** A form that the person picks at Google. */
      kind: "google-form";
      /** The same as above, for a `SeenForm`. */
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

/** What the panel saw when the person chose a form, as in `SeenTab`. */
export interface SeenForm {
  form: string;
  /**
   * In the order of the form. One that was deleted since stays at the end with
   * `isGone`, so that people still read its title where it was used. Null if they
   * were not read.
   */
  questions: (FormQuestion & { isGone?: true })[] | null;
  connectionId: string;
}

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
  /** Its help text, which shows in a small box beside it. */
  description?: string;
  /** Every setting has one. A field of the output has none. */
  field?: Field;
  /**
   * For a record in the output: where the node's settings list the names in it,
   * such as `seen.columns`. The variable picker then offers them before any run.
   * An entry with an `id` and a `title` stands for the name that is its id.
   */
  namesFrom?: string;
  /**
   * For a record in the output whose names are ids: the field beside it that lists
   * them in order, each with its `id` and `title`. People read the titles, and
   * never see that list itself.
   */
  titlesIn?: string;
  /**
   * For a record in the output: the names in it while a setting has one of these
   * values. `{column}` stands for a setting, and one that is empty gives no name.
   * `{sums.how} of {sums.column}` gives a name for each entry of the list `sums`.
   * A choice is written as people read it.
   */
  namesWhile?: ShowWhen & { names: string[] };
  /**
   * For a field of the output: the variable picker offers it only then. It always
   * offers what is inside.
   */
  offeredWhen?: ShowWhen;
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
  titlesIn?: string;
  namesWhile?: Shown["namesWhile"];
  offeredWhen?: ShowWhen;
  properties?: Record<string, DescribedSchema>;
  items?: DescribedSchema;
};
