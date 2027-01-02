/**
 * What the settings panel asks: what a table in somebody's app is like now, such
 * as a tab of a spreadsheet, or which questions a form has. Only the worker can open the saved login, so it
 * answers.
 */
export interface AskedTable {
  id: string;
  workspaceId: string;
  connectionId: string;
  /** The node that knows how to read it. */
  type: string;
  version: number;
  /** The app's own ids. */
  file: string;
  /** Null before a tab is chosen, and for a form. */
  tab: string | null;
  /** The row that names the columns. The first row of a tab is 1. */
  headingRow: number;
}

export interface FoundTable {
  /** What people call the file. */
  name: string;
  tabs: { id: string; name: string }[];
  /**
   * The tab that was asked for, or the only one if none was. Null if that tab
   * no longer exists, or if there are several to choose from.
   */
  tab: { id: string; name: string; columns: string[] } | null;
}

export interface FoundForm {
  /** What people call the form. */
  name: string;
  /** In the order of the form. Each title is there once. */
  questions: FormQuestion[];
}

export type FormQuestion = {
  /** The app's own, which stays when somebody renames the question. */
  id: string;
  title: string;
};

export type TableAnswer = FoundTable | FoundForm | { problem: string };

/** The questions that wait. A person waits for each, so an old one is ignored. */
export interface TableStore {
  /** Takes the oldest ones. Each is taken once: a person can ask again. */
  take(atMost: number): Promise<AskedTable[]>;
  answer(asked: AskedTable, answer: TableAnswer): Promise<void>;
}
