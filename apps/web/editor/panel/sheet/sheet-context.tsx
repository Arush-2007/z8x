"use client";

import type { TableAnswer } from "@z8x/core/contracts";
import type { NodeDescription, SeenTab } from "@z8x/core/node-format";
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Form } from "../form";
import { pickSpreadsheet } from "../google/picker";
import { GoogleProblem } from "../google/problem";
import { loadOAuth, loadPicker } from "../google/scripts";
import { tokenFor } from "../google/token";
import { usePanel } from "../panel-context";
import { readTable } from "../requests";
import { missingScopes } from "../use-account";
import { seenIn, type TableSettings, tableSettingsOf } from "./follow-columns";
import type { FoundRename, Renames } from "./use-renames";

type Tab = { id: string; name: string };

/**
 * The chosen spreadsheet, for every field that belongs to it. Only this file
 * knows that it is at Google: the fields for a tab and its columns do not.
 */
interface Sheet {
  /** What was seen the last time. Null before a spreadsheet is chosen. */
  seen: SeenTab | null;
  /** Null until they are read. The panel does not need them to open. */
  tabs: Tab[] | null;
  /** Columns that seem renamed since the step was saved. */
  renames: FoundRename[];
  isReading: boolean;
  /** While Google's window is open. */
  isChoosing: boolean;
  /** The last look at the tab failed, so the columns may be old ones. */
  isUnread: boolean;
  problem: string | null;
  /** The step now uses another account than the one that chose the file. */
  isOtherAccount: boolean;
  /** Opens the app's own window. */
  choose(): void;
  chooseTab(tab: Tab): void;
  /** Reads the tabs and the columns again. */
  reload(): void;
  /** What a person says about one of `renames`. Null takes the answer back. */
  sayRenamed(rename: FoundRename, isRenamed: boolean | null): void;
}

const nothing = () => {};
const SheetContext = createContext<Sheet>({
  seen: null,
  tabs: null,
  renames: [],
  isReading: false,
  isChoosing: false,
  isUnread: false,
  problem: null,
  isOtherAccount: false,
  choose: nothing,
  chooseTab: nothing,
  reload: nothing,
  sayRenamed: nothing,
});

export const useSheet = () => use(SheetContext);

const NOT_SET_UP = "Choosing a spreadsheet is not set up on this platform yet.";

interface Props {
  node: NodeDescription;
  form: Form;
  renames: Renames;
  /** `isByPerson` is false for what a look at the tab found by itself. */
  onChange: (form: Form, isByPerson: boolean) => void;
  /** Holds the last look at the tab until it has ended, for who has to wait. */
  readingRef: RefObject<Promise<void> | null>;
  children: ReactNode;
}

export function SheetProvider(props: Props) {
  const names = tableSettingsOf(props.node.input);
  return names ? <ChosenSheet {...props} names={names} /> : props.children;
}

function ChosenSheet({
  node,
  form,
  renames,
  onChange,
  readingRef,
  children,
  names,
}: Props & { names: TableSettings }) {
  const { account } = usePanel();
  const [tabs, setTabs] = useState<Tab[] | null>(null);
  const [doing, setDoing] = useState<"reading" | "choosing" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isUnread, setIsUnread] = useState(false);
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
  const canChoose = browser !== null;
  useEffect(() => {
    if (!canChoose) return;
    // Google's window has to open right after the click. If this fails, the click
    // tries it again and says so.
    Promise.all([loadOAuth(), loadPicker()]).catch(nothing);
  }, [canChoose]);

  const reload = useRef(nothing);
  const chosen = account?.chosen;
  const works =
    chosen &&
    !chosen.isRefused &&
    missingScopes(account.need, chosen).length === 0;
  const readsWith = works ? chosen.id : null;
  // Somebody may have changed the spreadsheet since the step was saved.
  useEffect(() => {
    if (readsWith === null) return;
    const timer = setTimeout(() => reload.current());
    return () => clearTimeout(timer);
  }, [readsWith]);

  const connectionId = account?.connectionId ?? "";

  const now = () => {
    const { values, hidden } = latest.current.form;
    return {
      spreadsheetId: String(values[names.file] ?? ""),
      tabId: String(values[names.tab] ?? ""),
      seen: seenIn(hidden[names.seen]),
    };
  };
  const change = (next: Form, isByPerson: boolean) => {
    const { onChange } = latest.current;
    latest.current.form = next;
    onChange(next, isByPerson);
  };
  const withTab = (chosen: Record<string, string>, seen: SeenTab): Form => {
    const { form } = latest.current;
    return {
      values: { ...form.values, ...chosen },
      hidden: {
        ...form.hidden,
        // In the order of what is saved, or the same would count as a change.
        [names.seen]: { ...seenIn(form.hidden[names.seen]), ...seen },
      },
    };
  };

  /** Does one thing at a time. `isLate` tells whether anybody still waits. */
  const start = async (
    what: "reading" | "choosing",
    work: (isLate: () => boolean) => Promise<void>,
  ) => {
    const mine = ++asked.current;
    const isLate = () => asked.current !== mine;
    setProblem(null);
    setDoing(what);
    try {
      await work(isLate);
    } catch (error) {
      if (!(error instanceof GoogleProblem)) console.error(error);
      if (!isLate()) {
        setProblem(
          error instanceof GoogleProblem
            ? error.message
            : "That did not work. Try again.",
        );
      }
    } finally {
      if (!isLate()) setDoing(null);
    }
  };

  const read = (isLate: () => boolean): Promise<void> => {
    const done = readNow(isLate);
    const ended = done.then(nothing, nothing).then(() => {
      if (readingRef.current === ended) readingRef.current = null;
    });
    readingRef.current = ended;
    return done;
  };
  /** Asks the worker, which has the saved login. Google asks nobody anything. */
  const readNow = async (isLate: () => boolean) => {
    const { spreadsheetId: file, tabId } = now();
    if (file === "") return;
    const { type, version } = node;
    const found: TableAnswer = await readTable({
      type,
      version,
      connectionId,
      file,
      tab: tabId === "" ? null : tabId,
    });
    if (isLate()) return;
    setIsUnread("problem" in found || (tabId !== "" && !found.tab));
    if ("problem" in found) {
      account?.readAgain();
      throw new GoogleProblem(found.problem);
    }
    setTabs(found.tabs);
    const { name: spreadsheet, tab } = found;
    if (tab) {
      const { id, name, columns } = tab;
      const next = withTab(
        { [names.tab]: id },
        { spreadsheet, tab: name, columns, connectionId },
      );
      change(renames.look(next), false);
    } else if (tabId !== "") {
      const { seen } = now();
      throw new GoogleProblem(
        `The tab ${seen?.tab ? `“${seen.tab}” ` : ""}no longer exists. Choose another one.`,
      );
    }
  };
  useEffect(() => {
    reload.current = () => {
      if (now().spreadsheetId !== "") void start("reading", read);
    };
  });

  /** Null when somebody closes one of Google's windows. */
  const pick = async (isLate: () => boolean) => {
    if (!browser) throw new GoogleProblem(NOT_SET_UP);
    const token = await tokenFor({
      clientId: browser.clientId,
      scopes: account?.need.scopes ?? [],
      email: account?.chosen?.accountName ?? null,
    });
    if (token === null || isLate()) return null;
    return pickSpreadsheet(browser, token, left.current.signal);
  };

  const seen = seenIn(form.hidden[names.seen]);
  const isCutOff = tabs === null || doing === "reading";
  const sheet: Sheet = {
    seen,
    tabs,
    renames: renames.foundIn(form),
    isReading: doing !== null,
    isChoosing: doing === "choosing",
    isUnread: isUnread && doing === null,
    problem,
    isOtherAccount:
      seen !== null &&
      connectionId !== "" &&
      seen.connectionId !== connectionId,
    choose: () =>
      start("choosing", async (isLate) => {
        let file: Awaited<ReturnType<typeof pickSpreadsheet>> = null;
        try {
          file = await pick(isLate);
        } finally {
          // The click may have come before a look at the tab had an answer, which
          // then came too late.
          if (!file && isCutOff && !isLate()) await read(isLate);
        }
        if (!file || isLate()) return;
        const { spreadsheetId, tabId, seen } = now();
        const isSame = file.id === spreadsheetId;
        if (!isSame) setTabs(null);
        const next = withTab(
          { [names.file]: file.id, [names.tab]: isSame ? tabId : "" },
          {
            tab: "",
            columns: null,
            ...(isSame && seen),
            spreadsheet: file.name,
            connectionId,
          },
        );
        change(next, true);
        await read(isLate);
      }),
    chooseTab(tab) {
      const { seen } = now();
      const next = withTab(
        { [names.tab]: tab.id },
        // Whether this account can open it is known only when Google answers.
        {
          connectionId,
          ...seen,
          spreadsheet: seen?.spreadsheet ?? "",
          tab: tab.name,
          columns: null,
        },
      );
      change(next, true);
      void start("reading", read);
    },
    reload: () => reload.current(),
    sayRenamed: (rename, isRenamed) =>
      change(renames.answer(form, rename, isRenamed), true),
  };
  return <SheetContext value={sheet}>{children}</SheetContext>;
}
