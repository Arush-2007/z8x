import { readFileSync } from "node:fs";
import { SHEET } from "./google-sheets/setup";

/** A question of a form, with what a person may choose. */
interface Question {
  title: string;
  choices: string[];
  isRequired: boolean;
}

interface FakeFormFile {
  title: string;
  isPublished: boolean;
  collectsEmail: boolean;
  questions: Question[];
}

/**
 * A new, empty Google Sheet in which the owner runs the script that makes the tabs
 * and the forms. It runs the script itself, so that the tests of the workflows use
 * the very columns that the script makes. What nobody could check without a real
 * account: how the forms look, and Google's own formulas.
 */
export class FakeSheetFile {
  readonly tabs: FakeTab[] = [new FakeTab(0, "Sheet1")];
  readonly forms: FakeFormFile[] = [];
  readonly run: { setUp(): void; updateChoices(): void };

  constructor() {
    const script = readFileSync(
      new URL("../scripts/internship-finder/google-setup.js", import.meta.url),
      "utf8",
    );
    const services = this.services();
    this.run = new Function(
      ...Object.keys(services),
      `${script}\nreturn { setUp, updateChoices };`,
    )(...Object.values(services));
  }

  tab(title: string): FakeTab {
    const tab = this.tabs.find((one) => one.title === title);
    if (!tab) throw new Error(`The script made no tab ${title}`);
    return tab;
  }

  form(title: string): FakeFormFile {
    const form = this.forms.find((one) => one.title === title);
    if (!form) throw new Error(`The script made no form ${title}`);
    return form;
  }

  private addTab(title: string): FakeTab {
    const tab = new FakeTab(1000 + this.tabs.length, title);
    this.tabs.push(tab);
    return tab;
  }

  private services() {
    const file = {
      getId: () => SHEET,
      getSheets: () => [...this.tabs],
      getSheetByName: (title: string) =>
        this.tabs.find((tab) => tab.title === title) ?? null,
      insertSheet: (title: string) => this.addTab(title),
      setSpreadsheetLocale() {},
      setSpreadsheetTimeZone() {},
    };
    const formAt: ReturnType<typeof this.newForm>[] = [];
    return {
      SpreadsheetApp: {
        getActiveSpreadsheet: () => file,
        openById: () => file,
        flush() {},
      },
      FormApp: {
        ItemType: { CHECKBOX: "checkbox" },
        PageNavigationType: { SUBMIT: "submit" },
        DestinationType: { SPREADSHEET: "spreadsheet" },
        create: (title: string) => {
          const form = this.newForm(title, formAt.length);
          formAt.push(form);
          return form;
        },
        openByUrl: (url: string) => formAt[Number(url.split("/").at(-2))],
        createTextValidation: () => ({
          requireTextIsUrl: () => ({ build: () => ({}) }),
        }),
      },
      Session: {
        getEffectiveUser: () => ({ getEmail: () => "owner@example.com" }),
      },
      Utilities: { sleep() {} },
    };
  }

  private newForm(title: string, at: number) {
    const saved: FakeFormFile = {
      title,
      isPublished: false,
      collectsEmail: false,
      questions: [],
    };
    this.forms.push(saved);
    const items: { kind: string; item: object }[] = [];
    const add = (kind: string) => {
      const question: Question = { title: "", choices: [], isRequired: false };
      saved.questions.push(question);
      const item = {
        getTitle: () => question.title,
        asCheckboxItem: () => item,
        createChoice: (text: string) => text,
        setTitle: (text: string) => set(() => (question.title = text)),
        setHelpText: () => item,
        setValidation: () => item,
        setRequired: (is: boolean) => set(() => (question.isRequired = is)),
        setChoices: (choices: string[]) => item.setChoiceValues(choices),
        setChoiceValues: (choices: string[]) =>
          set(() => (question.choices = choices)),
      };
      const set = (change: () => void) => {
        change();
        return item;
      };
      items.push({ kind, item });
      return item;
    };
    const editUrl = `https://forms.test/${at}/edit`;
    const form = {
      setDescription: () => form,
      setConfirmationMessage: () => form,
      setCollectEmail(is: boolean) {
        saved.collectsEmail = is;
        return form;
      },
      setPublished(is: boolean) {
        saved.isPublished = is;
        return form;
      },
      /** Google makes a tab with a column for the time and for each question. */
      setDestination: () => {
        const tab = this.addTab(`Form responses ${at + 1}`);
        tab.formUrl = editUrl;
        tab.columns = [
          "Timestamp",
          ...(saved.collectsEmail ? ["Email address"] : []),
          ...saved.questions.map((question) => question.title),
        ].map((name) => ({ name }));
      },
      getItems: (kind: string) =>
        items.filter((one) => one.kind === kind).map(({ item }) => item),
      getEditUrl: () => editUrl,
      getPublishedUrl: () => `https://forms.test/${at}/viewform`,
      addTextItem: () => add("text"),
      addDateItem: () => add("date"),
      addCheckboxItem: () => add("checkbox"),
      addMultipleChoiceItem: () => add("choice"),
      addPageBreakItem: () => ({ setTitle: () => ({}) }),
    };
    return form;
  }
}

/** A column, and which one it takes the day of if it holds a formula. */
interface Column {
  name: string;
  dayOf?: number;
}

const DAY_FORMULA =
  /^=ARRAYFORMULA\(IF\(ROW\(([A-Z]):\1\)=1,"([^"]+)",IF\(\1:\1="","",TEXT\(\1:\1,"yyyy-mm-dd"\)\)\)\)$/;

class FakeTab {
  columns: Column[] = [];
  /** Below the names of the columns. */
  below: string[][] = [];
  formUrl: string | null = null;

  constructor(
    readonly id: number,
    public title: string,
  ) {}

  /** All rows as Google shows them, also those that a formula fills. */
  rows(): string[][] {
    return [this.columns.map(({ name }) => name), ...this.below];
  }

  /**
   * A row with these values, by the names of the columns. A time is written as in
   * `2027-01-31T10:00:00Z`.
   */
  row(values: Record<string, string>): string[] {
    const names = this.columns.map(({ name }) => name);
    const unknown = Object.keys(values).filter((name) => !names.includes(name));
    if (unknown.length > 0) {
      throw new Error(`The tab ${this.title} has no column ${unknown}`);
    }
    return this.columns.map(({ name, dayOf }) =>
      dayOf === undefined
        ? (values[name] ?? "")
        : (values[names[dayOf] ?? ""] ?? "").slice(0, 10),
    );
  }

  getName = () => this.title;
  getSheetId = () => this.id;
  getFormUrl = () => this.formUrl;
  getLastColumn = () => this.columns.length;
  getLastRow = () => (this.columns.length > 0 ? 1 + this.below.length : 0);
  getDataRange = () => ({ getDisplayValues: () => this.rows() });
  setFrozenRows() {}
  insertColumnAfter() {}
  setName(title: string) {
    this.title = title;
    return this;
  }

  getRange(_row: number, column: number) {
    return {
      getDisplayValues: () => [this.columns.map(({ name }) => name)],
      setValues: ([names = [], ...rows]: string[][]) => {
        this.columns = names.map((name) => ({ name }));
        this.below = rows;
      },
      setValue: (name: string) => {
        this.columns[column - 1] = { name };
      },
      setFormula: (formula: string) => {
        const [, letter = "", name = ""] = DAY_FORMULA.exec(formula) ?? [];
        if (!name) throw new Error(`The tests do not know ${formula}`);
        this.columns[column - 1] = { name, dayOf: letter.charCodeAt(0) - 65 };
      },
    };
  }
}
