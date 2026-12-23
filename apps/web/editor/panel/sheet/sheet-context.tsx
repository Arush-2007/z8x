"use client";

import type { Json, JsonObject } from "@z8x/core/contracts";
import type { DescribedSchema, SeenTab } from "@z8x/core/node-format";
import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Form } from "../form";
import { settingsOf } from "../form";
import { GoogleRefusal } from "../google/ask";
import { pickSpreadsheet } from "../google/picker";
import { GoogleProblem } from "../google/problem";
import { loadOAuth, loadPicker } from "../google/scripts";
import { readColumns, readTabs, type Tab } from "../google/sheets";
import { forgetToken, tokenFor } from "../google/token";
import { usePanel } from "../panel-context";

/**
 * The chosen spreadsheet, for every field that belongs to it. Only this file
 * knows that it is at Google: the fields for a tab and its columns do not.
 */
interface Sheet {
  /** What was seen the last time. Null before a spreadsheet is chosen. */
  seen: SeenTab | null;
  /** Null until they are read. The panel does not need them to open. */
  tabs: Tab[] | null;
  isReading: boolean;
  problem: string | null;
  /** The step now uses another account than the one that chose the file. */
  isOtherAccount: boolean;
  /** Opens the app's own window. */
  choose(): void;
  chooseTab(tab: Tab): void;
  /** Reads the tabs and the columns again. */
  reload(): void;
}

const nothing = () => {};
const SheetContext = createContext<Sheet>({
  seen: null,
  tabs: null,
  isReading: false,
  problem: null,
  isOtherAccount: false,
  choose: nothing,
  chooseTab: nothing,
  reload: nothing,
});

export const useSheet = () => use(SheetContext);

const NOT_SET_UP = "Choosing a spreadsheet is not set up on this platform yet.";

export function SheetProvider({
  schema,
  form,
  onChange,
  children,
}: {
  schema: DescribedSchema;
  form: Form;
  onChange: (form: Form, ...changed: string[]) => void;
  children: ReactNode;
}) {
  const settings = settingsOf(schema);
  const setting = settings.find(({ field }) => field.kind === "google-sheet");
  const field = setting?.field.kind === "google-sheet" ? setting.field : null;

  const { account } = usePanel();
  const [tabs, setTabs] = useState<Tab[] | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The answers come later, when more may have been typed. */
  const latest = useRef({ form, onChange });
  useEffect(() => {
    latest.current = { form, onChange };
  });
  /** Counts what was asked for. An answer to something older comes too late. */
  const asked = useRef(0);
  /** Closes Google's window when somebody leaves the panel, such as by going back. */
  const left = useRef(new AbortController());
  useEffect(() => {
    left.current = new AbortController();
    return () => {
      asked.current++;
      left.current.abort();
    };
  }, []);

  const answer = account?.answer;
  const browser = answer && "login" in answer ? answer.login.browser : null;
  const canChoose = field !== null && browser !== null;
  useEffect(() => {
    if (!canChoose) return;
    // Google's window has to open right after the click. If this fails, the click
    // tries it again and says so.
    Promise.all([loadOAuth(), loadPicker()]).catch(nothing);
  }, [canChoose]);

  if (!setting || !field) return children;
  const { tabSetting, seenSetting } = field;
  const connectionId = account?.connectionId ?? "";

  const now = () => {
    const { values, hidden } = latest.current.form;
    return {
      spreadsheetId: String(values[setting.name] ?? ""),
      tabId: String(values[tabSetting] ?? ""),
      seen: seenIn(hidden[seenSetting]),
    };
  };
  const write = (chosen: Record<string, string>, seen: SeenTab) => {
    const { form, onChange } = latest.current;
    const next: Form = {
      values: { ...form.values, ...chosen },
      hidden: {
        ...form.hidden,
        // In the order of what is saved, or the same would count as a change.
        [seenSetting]: { ...seenIn(form.hidden[seenSetting]), ...seen },
      },
    };
    latest.current.form = next;
    // Whether a column is there decides about every setting.
    onChange(next, ...settings.map(({ name }) => name));
  };

  /** Asks Google something. `isLate` tells whether anybody still waits for it. */
  const ask = async (
    question: (token: string, isLate: () => boolean) => Promise<void>,
  ) => {
    const mine = ++asked.current;
    const isLate = () => asked.current !== mine;
    setProblem(browser ? null : NOT_SET_UP);
    if (!browser) return;
    setIsReading(true);
    let token: string | null = null;
    try {
      token = await tokenFor({
        clientId: browser.clientId,
        scopes: account?.need.scopes ?? [],
        email: account?.chosen?.accountName ?? null,
      });
      if (token !== null && !isLate()) await question(token, isLate);
    } catch (error) {
      if (token && error instanceof GoogleRefusal && error.status === 401) {
        forgetToken(token);
      }
      if (!(error instanceof GoogleProblem)) console.error(error);
      if (!isLate()) {
        setProblem(
          error instanceof GoogleProblem
            ? error.message
            : "That did not work. Try again.",
        );
      }
    } finally {
      if (!isLate()) setIsReading(false);
    }
  };

  const readTab = async (
    token: string,
    isLate: () => boolean,
    spreadsheet: string,
    tab: Tab,
  ) => {
    const columns = await readColumns(token, now().spreadsheetId, tab);
    if (isLate()) return;
    write(
      { [tabSetting]: tab.id },
      { spreadsheet, tab: tab.name, columns, connectionId },
    );
  };

  const readAll = async (token: string, isLate: () => boolean) => {
    const { spreadsheetId, tabId } = now();
    const { name, tabs } = await readTabs(token, spreadsheetId);
    if (isLate()) return;
    setTabs(tabs);
    const only = tabs.length === 1 ? tabs[0] : undefined;
    const tab = tabId === "" ? only : tabs.find(({ id }) => id === tabId);
    if (tab) return readTab(token, isLate, name, tab);
    if (tabId === "") return;
    const gone = now().seen?.tab;
    throw new GoogleProblem(
      `The tab ${gone ? `“${gone}” ` : ""}no longer exists. Choose another one.`,
    );
  };

  const seen = seenIn(form.hidden[seenSetting]);
  const sheet: Sheet = {
    seen,
    tabs,
    isReading,
    problem,
    isOtherAccount:
      seen !== null &&
      connectionId !== "" &&
      seen.connectionId !== connectionId,
    choose: () =>
      ask(async (token, isLate) => {
        if (!browser) return;
        const file = await pickSpreadsheet(browser, token, left.current.signal);
        if (!file || isLate()) return;
        const { spreadsheetId, tabId, seen } = now();
        const isSame = file.id === spreadsheetId;
        if (!isSame) setTabs(null);
        write(
          { [setting.name]: file.id, [tabSetting]: isSame ? tabId : "" },
          {
            tab: "",
            columns: null,
            ...(isSame && seen),
            spreadsheet: file.name,
            connectionId,
          },
        );
        await readAll(token, isLate);
      }),
    chooseTab(tab) {
      const { seen } = now();
      const spreadsheet = seen?.spreadsheet ?? "";
      write(
        { [tabSetting]: tab.id },
        // Whether this account can open it is known only when Google answers.
        {
          connectionId,
          ...seen,
          spreadsheet,
          tab: tab.name,
          columns: null,
        },
      );
      void ask((token, isLate) => readTab(token, isLate, spreadsheet, tab));
    },
    reload: () => ask(readAll),
  };
  return <SheetContext value={sheet}>{children}</SheetContext>;
}

function seenIn(saved: Json | undefined): SeenTab | null {
  return (saved as (JsonObject & SeenTab) | null | undefined) ?? null;
}
