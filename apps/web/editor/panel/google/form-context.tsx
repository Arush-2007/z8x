"use client";

import type { FoundForm } from "@z8x/core/contracts";
import type { NodeDescription, SeenForm } from "@z8x/core/node-format";
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useRef,
} from "react";
import type { Form } from "../form";
import { readTable } from "../requests";
import {
  type FormSettings,
  formSettingsOf,
  seenAfter,
  seenFormIn,
} from "./seen-form";
import { type IsLate, useGoogleFile } from "./use-google-file";

/** The chosen Google Form, for its field. */
interface ChosenForm {
  /** What was seen the last time. Null before a form is chosen. */
  seen: SeenForm | null;
  isReading: boolean;
  /** While Google's window is open. */
  isChoosing: boolean;
  problem: string | null;
  /** The step now uses another account than the one that chose the form. */
  isOtherAccount: boolean;
  /** Opens Google's own window. */
  choose(): void;
  /** Takes a form that this account has chosen before. */
  take(form: { id: string; name: string }): void;
  /** Reads the questions again. */
  reload(): void;
}

const nothing = () => {};
const FormContext = createContext<ChosenForm>({
  seen: null,
  isReading: false,
  isChoosing: false,
  problem: null,
  isOtherAccount: false,
  choose: nothing,
  take: nothing,
  reload: nothing,
});

export const useChosenForm = () => use(FormContext);

interface Props {
  node: NodeDescription;
  form: Form;
  /** `isOther` also when the same form has other questions now. */
  onChange: (form: Form, isOther: boolean) => void;
  /** Holds the last look at the form until it has ended, for who has to wait. */
  readingRef: RefObject<Promise<void> | null>;
  children: ReactNode;
}

export function FormProvider(props: Props) {
  const names = formSettingsOf(props.node.input);
  return names ? <Chosen {...props} names={names} /> : props.children;
}

function Chosen({
  node: { type, version },
  form,
  onChange,
  readingRef,
  children,
  names,
}: Props & { names: FormSettings }) {
  /** The answers come later, when more may have been changed. */
  const latest = useRef({ form, onChange });
  useEffect(() => {
    latest.current = { form, onChange };
  });
  const now = () => {
    const { values, hidden } = latest.current.form;
    return {
      file: String(values[names.file] ?? ""),
      seen: seenFormIn(hidden[names.seen]),
    };
  };
  const write = (file: string, seen: SeenForm) => {
    const { form, onChange } = latest.current;
    const next: Form = {
      values: { ...form.values, [names.file]: file },
      hidden: { ...form.hidden, [names.seen]: { ...seen } },
    };
    // Nothing new, so what is said below the settings still holds.
    if (JSON.stringify(next) === JSON.stringify(form)) return;
    latest.current.form = next;
    onChange(next, true);
  };

  const reload = () => {
    if (now().file !== "") void google.start("reading", read);
  };
  const google = useGoogleFile("form", readingRef, () => reload());
  const { connectionId } = google;
  const read = (isLate: IsLate) => google.look(() => readNow(isLate), isLate);
  /** Asks the worker, which has the saved login. Google asks nobody anything. */
  const readNow = async (isLate: IsLate) => {
    const { file } = now();
    if (file === "") return;
    const found = await readTable<FoundForm>({
      type,
      version,
      connectionId,
      file,
      tab: null,
      headingRow: 1,
    });
    if (isLate()) return;
    if ("problem" in found) return google.failWith(found.problem);
    write(file, seenAfter(now().seen, found, connectionId));
  };

  const take = async (
    { id, name }: { id: string; name: string },
    isLate: IsLate,
  ) => {
    const { file, seen } = now();
    const questions = id === file ? (seen?.questions ?? null) : null;
    write(id, { form: name, questions, connectionId });
    await read(isLate);
  };

  const seen = seenFormIn(form.hidden[names.seen]);
  const isCutOff = google.isLooking || (seen?.questions ?? null) === null;
  const chosen: ChosenForm = {
    seen,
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
    take: (form) =>
      void google.start("reading", (isLate) => take(form, isLate)),
    reload,
  };
  return <FormContext value={chosen}>{children}</FormContext>;
}
