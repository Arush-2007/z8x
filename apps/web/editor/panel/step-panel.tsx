"use client";

import type { JsonObject } from "@z8x/core/contracts";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
} from "../../components/ui/dialog";
import { textOfAnswer, textOfMissing } from "../../credentials/login-answers";
import { loginAddress } from "../../credentials/requests";
import { useEditor } from "../editor-context";
import type { StepPanelProps } from "../step-panel-props";
import { Account } from "./account";
import {
  type Form,
  type FormProblem,
  isSameItem,
  openForm,
  placesOf,
  problemsInForm,
  saveForm,
  sortProblems,
} from "./form";
import { AllMessages, Messages, ProblemLine } from "./message";
import { NextRuns } from "./next-times";
import { PanelProvider } from "./panel-context";
import { checkStep } from "./requests";
import { SettingsForm } from "./settings-form";
import { followColumns, seenIn, tableSettingsOf } from "./sheet/follow-columns";
import { SheetProvider } from "./sheet/sheet-context";
import { isSettled } from "./sheet/table-problems";
import { useRenames } from "./sheet/use-renames";
import { isTitleInput, StepTitle } from "./step-title";
import { TriggerPart } from "./trigger";
import { useAccount } from "./use-account";

/**
 * The settings of one step, for any node, built from the node's description.
 * Give it a `key` of the step's id: it keeps what is typed until it closes.
 */
export function StepPanel({
  step,
  node,
  earlierSteps,
  usedNames,
  problems: draftProblems,
  workflowId,
  onSave,
  onClose,
  saveDraft,
  returned,
}: StepPanelProps) {
  const [opened] = useState(() => ({
    name: step.name,
    connectionId: step.connectionId,
    form: openForm(
      node.input,
      step.settings,
      (id) => earlierSteps.find((earlier) => earlier.step.id === id)?.step.name,
    ),
  }));
  const [name, setName] = useState(opened.name);
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [connectionId, setConnectionId] = useState(
    returned?.connectionId ?? opened.connectionId,
  );
  const account = useAccount(node.connection, connectionId, setConnectionId);
  const [form, setForm] = useState(opened.form);
  // What is missing in a new step is said when it is saved, not at once.
  const [problems, setProblems] = useState<FormProblem[]>(() =>
    draftProblems.filter(
      ({ stepId, kind }) => stepId === step.id && kind === "reference",
    ),
  );
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  /** Where the person wants to go while something is not saved. */
  const [leavingFor, setLeavingFor] = useState<"canvas" | "app" | null>(null);
  const [loginProblem, setLoginProblem] = useState(
    textOfAnswer(returned?.answer ?? null),
  );
  const headerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLFormElement>(null);
  /** Counts the tries to save. An answer to an older one comes too late. */
  const tries = useRef(0);
  useEffect(
    () => () => {
      tries.current++;
    },
    [],
  );

  const sorted = useMemo(
    () => sortProblems(problems, placesOf(node.input, form)),
    [problems, node.input, form],
  );
  const table = useMemo(() => tableSettingsOf(node.input), [node.input]);
  const renames = useRenames(node, opened.form);
  const foundRenames = renames.foundIn(form);
  /** What the panel saw by itself is no change of the person. */
  const typed = ({ values, hidden }: Form) => ({
    values,
    hidden: table ? { ...hidden, [table.seen]: null } : hidden,
  });
  const hasChanges =
    nameProblem !== null ||
    JSON.stringify([name, connectionId, typed(form)]) !==
      JSON.stringify([opened.name, opened.connectionId, typed(opened.form)]) ||
    foundRenames.some(({ isRenamed }) => isRenamed);
  const { nodeOf } = useEditor();
  const followFrom =
    (form: Form): Parameters<StepPanelProps["onSave"]>[1] =>
    (draft) =>
      followColumns(draft, step, nodeOf, renames.saidIn(form));

  /** Saved without an answer, nobody would ever be asked again. */
  const unanswered = (form: Form): FormProblem[] =>
    renames.foundIn(form).flatMap(({ was, is, isRenamed }) =>
      table && isRenamed === null
        ? {
            setting: table.tab,
            kind: "question",
            message: `Say whether “${is}” is still the column “${was}”`,
          }
        : [],
    );

  /** The form as it is now, also for what was started before. */
  const latest = useRef(form);
  /** Those of the chosen tab. A node without a table has none to wait for. */
  const hasColumns = ({ hidden }: Form) =>
    table === null || Boolean(seenIn(hidden[table.seen])?.columns);

  const change = (next: Form, ...changed: string[]) => {
    latest.current = next;
    setForm(next);
    setFailure(null);
    // Said about what was there before.
    setProblems((now) =>
      now.filter(
        ({ setting }) =>
          setting !== null &&
          (isSameItem(form, next, setting) ||
            !changed.some(
              (place) => setting === place || setting.startsWith(`${place}.`),
            )),
      ),
    );
  };

  const changeTable = (next: Form, isByPerson: boolean) => {
    const before = latest.current;
    latest.current = next;
    setForm(next);
    if (isByPerson) setFailure(null);
    setProblems((now) =>
      now.filter((problem) =>
        problem.setting === null
          ? !isByPerson
          : !isSettled(node.input, problem, before, next),
      ),
    );
  };

  const changeByPerson: typeof change = (...changed) => {
    // The picker is beside the form, so it can still be clicked.
    if (!isSaving) change(...changed);
  };
  /** Columns that were asked for, and did not arrive yet. */
  const reading = useRef<Promise<void> | null>(null);

  const refuse = (found: FormProblem[]) => {
    // Drawn at once, so that there is something to scroll to.
    flushSync(() => setProblems(found));
    contentRef.current
      // The first of them, which is the list of all when there are several.
      ?.querySelector('[data-slot^="form-message"]')
      ?.scrollIntoView({ block: "center" });
  };

  const goTo = (place: string) => {
    const parts = place.split(".");
    const find = (length: number) =>
      contentRef.current?.querySelector(
        `[data-place="${CSS.escape(parts.slice(0, length).join("."))}"]`,
      );
    // Or to what is around it, when it is not on the screen itself.
    const field = parts.reduceRight<Element | null | undefined>(
      (found, _, index) => found ?? find(index + 1),
      null,
    );
    field?.scrollIntoView({ block: "center" });
    field
      ?.querySelector<HTMLElement>("input, textarea, button")
      ?.focus({ preventScroll: true });
  };

  const close = () => {
    tries.current++;
    setIsSaving(false);
    if (hasChanges) return setLeavingFor("canvas");
    const seen = table && form.hidden[table.seen];
    if (
      seen &&
      // The next one who opens it is asked again.
      !foundRenames.some(({ isRenamed }) => isRenamed === null) &&
      JSON.stringify(seen) !== JSON.stringify(opened.form.hidden[table.seen])
    ) {
      // Such as a new column, which later steps can then use.
      const { name, connectionId } = step;
      const settings = { ...step.settings, [table.seen]: seen };
      onSave({ name, connectionId, settings }, followFrom(form));
    }
    onClose();
  };

  const logIn = async () => {
    if (!node.connection || isSaving) return;
    setLeavingFor(null);
    setLoginProblem(null);
    setIsSaving(true);
    // The step itself may be new. The way back leads to it.
    const isSaved = await saveDraft();
    if (isSaved) {
      const { type, version } = node;
      const back = { workflow: workflowId, step: step.id, type, version };
      // Going back in the browser may show this page as it was left.
      window.addEventListener("pageshow", () => setIsSaving(false), {
        once: true,
      });
      window.location.assign(loginAddress(node.connection.app, back));
      return;
    }
    setIsSaving(false);
    setLoginProblem(
      "Your last changes to the workflow could not be saved, so you stay here. Try again when they are.",
    );
  };
  const { answer } = account ?? {};
  // What this step needs itself, the account says below.
  const leftOut = textOfMissing(
    (returned?.missing ?? "")
      .split(" ")
      .filter((scope) => !node.connection?.scopes?.includes(scope))
      .join(" "),
    answer && "login" in answer ? answer.login.scopeNames : {},
  );
  const accountPart = account ? (
    <>
      {leftOut ? (
        <p role="alert" className="text-sm">
          {leftOut}
        </p>
      ) : null}
      {loginProblem ? (
        <ProblemLine role="alert">{loginProblem}</ProblemLine>
      ) : null}
      <Account
        account={account}
        onLogIn={() => (hasChanges ? setLeavingFor("app") : void logIn())}
      />
    </>
  ) : null;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    // The dialogs inside are not inside this form on the page, but React still
    // tells it about them.
    if (event.target !== event.currentTarget || isSaving) return;
    if (nameProblem) {
      headerRef.current?.querySelector("input")?.focus();
      return;
    }
    const found = [...problemsInForm(node.input, form), ...unanswered(form)];
    if (found.length > 0) return refuse(found);

    const thisTry = ++tries.current;
    const focused = document.activeElement;
    setIsSaving(true);
    setFailure(null);
    const { type, version } = node;
    let checked: Form;
    let settings: JsonObject;
    let answer: Awaited<ReturnType<typeof checkStep>>;
    // Columns may arrive meanwhile. They are saved with the step, so it is checked
    // with them.
    do {
      if (!hasColumns(latest.current)) await reading.current;
      if (tries.current !== thisTry) return;
      checked = latest.current;
      settings = saveForm(
        node.input,
        checked,
        (typed) =>
          earlierSteps.find((earlier) => earlier.step.name === typed)?.step.id,
      );
      answer = await checkStep({ type, version, settings });
      if (tries.current !== thisTry) return;
    } while (latest.current !== checked);
    setIsSaving(false);
    // A form that is inert loses the focus.
    requestAnimationFrame(() => {
      if (focused instanceof HTMLElement)
        focused.focus({ preventScroll: true });
    });
    const asked = unanswered(checked);
    if (asked.length > 0) return refuse(asked);
    if ("problem" in answer) return setFailure(answer.problem);
    if (answer.problems.length > 0) return refuse(answer.problems);
    onSave(
      {
        name,
        settings,
        connectionId: account?.connectionId ?? connectionId,
      },
      followFrom(checked),
    );
    onClose();
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent
        className="max-h-[85vh]"
        onEscapeKeyDown={(event) => {
          // There it ends only the renaming. The dialog hears the key first.
          if (isTitleInput(event.target)) event.preventDefault();
        }}
      >
        <DialogHeader ref={headerRef} inert={isSaving}>
          <StepTitle
            name={name}
            usedNames={usedNames}
            onRename={setName}
            problem={nameProblem}
            onProblem={setNameProblem}
          />
          <DialogDescription>{node.input.description}</DialogDescription>
        </DialogHeader>
        <PanelProvider
          workflowId={workflowId}
          earlierSteps={earlierSteps}
          problems={sorted}
          account={account}
        >
          <form
            ref={contentRef}
            onSubmit={save}
            noValidate
            inert={isSaving}
            // Nothing in it may make the whole panel scroll sideways.
            className="mt-4 min-w-0 space-y-8"
          >
            <AllMessages problems={sorted} onGoTo={goTo} />
            {node.connection?.optional ? null : accountPart}
            {account?.hidesSettings ? null : (
              <>
                <TriggerPart
                  start={node.start}
                  workflowId={workflowId}
                  stepId={step.id}
                />
                <SheetProvider
                  node={node}
                  form={form}
                  renames={renames}
                  onChange={changeTable}
                  readingRef={reading}
                >
                  <SettingsForm
                    schema={node.input}
                    form={form}
                    onChange={changeByPerson}
                  />
                </SheetProvider>
                {node.start === "schedule" ? (
                  <NextRuns schema={node.input} form={form} />
                ) : null}
                {node.connection?.optional ? accountPart : null}
                <Messages messages={sorted.get(null) ?? []} />
                {failure ? (
                  <ProblemLine role="alert">{failure}</ProblemLine>
                ) : null}
                <DialogFooter className="mt-4">
                  <Button type="submit" disabled={isSaving}>
                    Save
                  </Button>
                </DialogFooter>
              </>
            )}
          </form>
        </PanelProvider>
        <AlertDialog
          open={leavingFor !== null}
          onOpenChange={(open) => !open && setLeavingFor(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {leavingFor === "app"
                  ? "Log in without saving?"
                  : "Close without saving?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                What you changed in {name} will be lost.
                {leavingFor === "app"
                  ? " The app opens in this tab, and brings you back to this step."
                  : null}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <AlertDialogAction
                onClick={() =>
                  leavingFor === "app" ? void logIn() : onClose()
                }
              >
                {leavingFor === "app"
                  ? "Log in without saving"
                  : "Close without saving"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
