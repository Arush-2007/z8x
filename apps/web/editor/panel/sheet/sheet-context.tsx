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
import { columnsToChoose } from "./missing-columns";
import { seenIn, type TableSettings, tableSettingsOf } from "./table-settings";

type Tab = { id: string; name: string };

/**
 * The chosen spreadsheet, for every field that belongs to it. Only this file
 * knows that it is at Google: the fields for a tab and its columns do not.
 */
interface Sheet {
  /** What was seen the last time. Null before a spreadsheet is chosen. */
  seen: SeenTab | null;
  /** Those that a setting can name. Null until they are read. */
  columns: string[] | null;
  /** Null until they are read. The panel does not need them to open. */
  tabs: Tab[] | null;
  /** The row that names the columns. */
  headingRow: number;
  isReading: boolean;
  /** While Google's window is open. */
  isChoosing: boolean;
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
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const SheetContext = createContext<Sheet>({
  seen: null,
  columns: null,
  tabs: null,
  headingRow: 1,
  isReading: false,
  isChoosing: false,
  problem: null,
  isOtherAccount: false,
  choose: nothing,
  chooseTab: nothing,
  reload: nothing,
});

export const useSheet = () => use(SheetContext);

/** So that typing 12 does not ask for row 1 as well. */
const TYPING_MS = 400;

const NOT_SET_UP = "Choosing a spreadsheet is not set up on this platform yet.";

interface Props {
  node: NodeDescription;
  form: Form;
  /** `isOtherTab` also when the same tab has other columns now. */
  onChange: (form: Form, isOtherTab: boolean) => void;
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
  onChange,
  readingRef,
  children,
  names,
}: Props & { names: TableSettings }) {
  const { account } = usePanel();
  const [tabs, setTabs] = useState<Tab[] | null>(null);
  const [doing, setDoing] = useState<"reading" | "choosing" | null>(null);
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
  const canChoose = browser !== null;
  useEffect(() => {
    if (!canChoose) return;
    // Google's window has to open right after the click. If this fails, the click
    // tries it again and says so.
    Promise.all([loadOAuth(), loadPicker()]).catch(nothing);
  }, [canChoose]);

  const reload = useRef<(afterMs?: number) => void>(nothing);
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
      headingRow: Number(values[names.headingRow]),
      seen: seenIn(hidden[names.seen]),
    };
  };
  const write = (chosen: Record<string, string>, seen: SeenTab) => {
    const { form, onChange } = latest.current;
    const next: Form = {
      values: { ...form.values, ...chosen },
      hidden: {
        ...form.hidden,
        // In the order of what is saved, or the same would count as a change.
        [names.seen]: { ...seenIn(form.hidden[names.seen]), ...seen },
      },
    };
    // Nothing new, so what is said below the settings still holds.
    if (JSON.stringify(next) === JSON.stringify(form)) return;
    latest.current.form = next;
    const tabIn = ({ values, hidden }: Form) =>
      JSON.stringify([
        values[names.file],
        values[names.tab],
        seenIn(hidden[names.seen])?.columns,
      ]);
    onChange(next, tabIn(next) !== tabIn(form));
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

  const read = (isLate: () => boolean, afterMs = 0): Promise<void> => {
    const done =
      afterMs === 0
        ? readNow(isLate)
        : pause(afterMs).then(() => (isLate() ? undefined : readNow(isLate)));
    const ended = done.then(nothing, nothing).then(() => {
      if (readingRef.current === ended) readingRef.current = null;
    });
    readingRef.current = ended;
    return done;
  };
  /** Asks the worker, which has the saved login. Google asks nobody anything. */
  const readNow = async (isLate: () => boolean) => {
    const { spreadsheetId: file, tabId, headingRow } = now();
    // Saving says what is wrong with the number of the row.
    if (file === "" || !Number.isInteger(headingRow) || headingRow < 1) return;
    const { type, version } = node;
    const found: TableAnswer = await readTable({
      type,
      version,
      connectionId,
      file,
      tab: tabId === "" ? null : tabId,
      headingRow,
    });
    if (isLate()) return;
    if ("problem" in found) {
      account?.readAgain();
      throw new GoogleProblem(found.problem);
    }
    setTabs(found.tabs);
    const { name: spreadsheet, tab } = found;
    if (tab) {
      const { id, name, columns } = tab;
      write(
        { [names.tab]: id },
        { spreadsheet, tab: name, columns, connectionId },
      );
    } else if (tabId !== "") {
      const { seen } = now();
      throw new GoogleProblem(
        `The tab ${seen?.tab ? `“${seen.tab}” ` : ""}no longer exists. Choose another one.`,
      );
    }
  };
  useEffect(() => {
    reload.current = (afterMs) => {
      if (now().spreadsheetId === "") return;
      void start("reading", (isLate) => read(isLate, afterMs));
    };
  });

  const headingRow = form.values[names.headingRow];
  /** Nobody may choose a name from the row that was read before. */
  const forget = useRef(nothing);
  useEffect(() => {
    forget.current = () => {
      const { seen } = now();
      // Without any, the panel already asks for the right row, and goes on doing so.
      if (seen?.columns?.length) write({}, { ...seen, columns: null });
    };
  });
  const lastHeadingRow = useRef(headingRow);
  // Another row names the columns, so those that were seen are old.
  useEffect(() => {
    if (lastHeadingRow.current === headingRow) return;
    lastHeadingRow.current = headingRow;
    forget.current();
    reload.current(TYPING_MS);
  }, [headingRow]);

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
    columns: columnsToChoose(node.input, form),
    tabs,
    headingRow: Number(headingRow),
    isReading: doing !== null,
    isChoosing: doing === "choosing",
    problem,
    isOtherAccount:
      seen !== null &&
      connectionId !== "" &&
      seen.connectionId !== connectionId,
    choose: () =>
      start("choosing", async (isLate) => {
        // The click may have come before a look at the tab had an answer, which
        // then came too late.
        const readCutOff = async () => {
          if (isCutOff && !isLate()) await read(isLate);
        };
        let file: Awaited<ReturnType<typeof pickSpreadsheet>>;
        try {
          file = await pick(isLate);
        } catch (error) {
          // The person hears what went wrong with their click.
          await readCutOff().catch(nothing);
          throw error;
        }
        if (!file) return readCutOff();
        if (isLate()) return;
        const { spreadsheetId, tabId, seen } = now();
        const isSame = file.id === spreadsheetId;
        if (!isSame) setTabs(null);
        write(
          { [names.file]: file.id, [names.tab]: isSame ? tabId : "" },
          {
            tab: "",
            columns: null,
            ...(isSame && seen),
            spreadsheet: file.name,
            connectionId,
          },
        );
        await read(isLate);
      }),
    chooseTab(tab) {
      const { seen } = now();
      write(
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
      void start("reading", (isLate) => read(isLate));
    },
    reload: () => reload.current(),
  };
  return <SheetContext value={sheet}>{children}</SheetContext>;
}
