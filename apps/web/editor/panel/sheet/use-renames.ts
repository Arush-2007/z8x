import { renamesBetween } from "@z8x/core/columns";
import type { DescribedSchema, NodeDescription } from "@z8x/core/node-format";
import { useState } from "react";
import type { Form } from "../form";
import {
  type IsRenamed,
  seenIn,
  type TableSettings,
  tableSettingsOf,
  withNewNames,
} from "./follow-columns";

/** A column whose place now has another name. */
export interface FoundRename {
  was: string;
  is: string;
  /** Null until a person has said whether it is still the same column. */
  isRenamed: boolean | null;
}

export interface Renames {
  /** In the chosen tab, since the panel first saw it. */
  foundIn(form: Form): FoundRename[];
  /** The same, for one column. */
  saidIn(form: Form): IsRenamed;
  /** The form with what the answer means for it. Null takes an answer back. */
  answer(form: Form, rename: FoundRename, isRenamed: boolean | null): Form;
  /** After a look at the tab, which the form already has. */
  look(form: Form): Form;
}

/**
 * What a person says about columns that seem to have a new name. Nobody else can
 * tell a renamed column from one that took the place of another.
 */
export function useRenames(node: NodeDescription, opened: Form): Renames {
  const names = tableSettingsOf(node.input);
  /** The columns of each tab as they were first seen, by `tableIn`. */
  const [first, setFirst] = useState<ReadonlyMap<string, string[]>>(() =>
    withColumns(new Map(), opened, names),
  );
  const [answers, setAnswers] = useState<ReadonlyMap<string, boolean>>(
    new Map(),
  );
  if (!names) {
    return {
      foundIn: () => [],
      saidIn: () => () => null,
      answer: (form) => form,
      look: (form) => form,
    };
  }

  const keyOf = (form: Form, was: string, is: string) =>
    JSON.stringify([tableIn(form, names), was, is]);
  const columnsIn = (form: Form) =>
    seenIn(form.hidden[names.seen])?.columns ?? [];
  const renamed = (form: Form, was: string, is: string) =>
    withNewNames(node.input, form, new Map([[was, is]]));

  return {
    foundIn(form) {
      const before = first.get(tableIn(form, names)) ?? [];
      return [...renamesBetween(before, columnsIn(form))].map(([was, is]) => ({
        was,
        is,
        isRenamed: answers.get(keyOf(form, was, is)) ?? null,
      }));
    },
    saidIn: (form) => (was, is) => answers.get(keyOf(form, was, is)) ?? null,
    answer(form, { was, is, isRenamed: last }, isRenamed) {
      const next = new Map(answers);
      if (isRenamed === null) next.delete(keyOf(form, was, is));
      else next.set(keyOf(form, was, is), isRenamed);
      setAnswers(next);
      if (isRenamed) return renamed(form, was, is);
      return last ? renamed(form, is, was) : form;
    },
    look(form) {
      setFirst((first) => withColumns(first, form, names));
      // It has yet another name now, so the form goes back to the one that the
      // next question is about.
      const next = new Map(answers);
      let now = form;
      for (const [key, isRenamed] of answers) {
        const [table, was, is] = JSON.parse(key) as [string, string, string];
        if (!isRenamed || table !== tableIn(form, names)) continue;
        if (columnsIn(form).includes(is)) continue;
        now = renamed(now, is, was);
        next.delete(key);
      }
      if (next.size < answers.size) setAnswers(next);
      return now;
    },
  };
}

const tableIn = ({ values }: Form, { file, tab }: TableSettings) =>
  JSON.stringify([values[file], values[tab]]);

/** With the columns of the tab in the form, if it was never seen before. */
function withColumns(
  first: ReadonlyMap<string, string[]>,
  form: Form,
  names: TableSettings | null,
): ReadonlyMap<string, string[]> {
  const columns = names && seenIn(form.hidden[names.seen])?.columns;
  if (!columns || first.has(tableIn(form, names))) return first;
  return new Map(first).set(tableIn(form, names), columns);
}

/**
 * A form from before, for somebody who goes back to it. A look at the tab may have
 * taken an answer back since, because the column has yet another name.
 */
export function withLaterAnswers(
  schema: DescribedSchema,
  form: Form,
  last: FoundRename[],
  now: FoundRename[],
): Form {
  const saidIn = (found: FoundRename[]) =>
    new Map(
      found.flatMap(({ was, is, isRenamed }) => (isRenamed ? [[was, is]] : [])),
    );
  const [before, after] = [saidIn(last), saidIn(now)];
  const backwards = [...before].flatMap(([was, is]): [string, string][] =>
    after.get(was) === is ? [] : [[is, was]],
  );
  const forwards = [...after].filter(([was, is]) => before.get(was) !== is);
  return withNewNames(
    schema,
    withNewNames(schema, form, new Map(backwards)),
    new Map(forwards),
  );
}
