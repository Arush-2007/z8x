"use client";

import type { FoundTable } from "@z8x/core/contracts";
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
import { GoogleProblem } from "../google/problem";
import { type IsLate, useGoogleFile } from "../google/use-google-file";
import { readTable } from "../requests";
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
  /** Takes a spreadsheet that this account has chosen before. */
  take(file: { id: string; name: string }): void;
  chooseTab(tab: Tab): void;
  /** Reads the tabs and the columns again. */
  reload(): void;
}

const nothing = () => {};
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
  take: nothing,
  chooseTab: nothing,
  reload: nothing,
});

export const useSheet = () => use(SheetContext);

/** So that typing 12 does not ask for row 1 as well. */
const TYPING_MS = 400;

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
  const [tabs, setTabs] = useState<Tab[] | null>(null);
  /** The answers come later, when more may have been typed. */
  const latest = useRef({ form, onChange });
  useEffect(() => {
    latest.current = { form, onChange };
  });
  const reload = useRef<(afterMs?: number) => void>(nothing);
  const google = useGoogleFile("spreadsheet", readingRef, () =>
    reload.current(),
  );
  const { connectionId } = google;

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

  const read = (isLate: IsLate, afterMs?: number) =>
    google.look(() => readNow(isLate), isLate, afterMs);
  /** Asks the worker, which has the saved login. Google asks nobody anything. */
  const readNow = async (isLate: IsLate) => {
    const { spreadsheetId: file, tabId, headingRow } = now();
    // Saving says what is wrong with the number of the row.
    if (file === "" || !Number.isInteger(headingRow) || headingRow < 1) return;
    const { type, version } = node;
    const found = await readTable<FoundTable>({
      type,
      version,
      connectionId,
      file,
      tab: tabId === "" ? null : tabId,
      headingRow,
    });
    if (isLate()) return;
    if ("problem" in found) return google.failWith(found.problem);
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
      void google.start("reading", (isLate) => read(isLate, afterMs));
    };
  });

  const take = async (file: { id: string; name: string }, isLate: IsLate) => {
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
  };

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

  const seen = seenIn(form.hidden[names.seen]);
  const isCutOff = tabs === null || google.isLooking;
  const sheet: Sheet = {
    seen,
    columns: columnsToChoose(node.input, form),
    tabs,
    headingRow: Number(headingRow),
    isReading: google.isReading,
    isChoosing: google.isChoosing,
    problem: google.problem,
    isOtherAccount:
      seen !== null &&
      connectionId !== "" &&
      seen.connectionId !== connectionId,
    choose: () =>
      google.choose(async (isLate) => {
        if (isCutOff) await read(isLate);
      }, take),
    take: (file) =>
      void google.start("reading", (isLate) => take(file, isLate)),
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
      void google.start("reading", read);
    },
    reload: () => reload.current(),
  };
  return <SheetContext value={sheet}>{children}</SheetContext>;
}
