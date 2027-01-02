"use client";

import type { JsonObject } from "@z8x/core/contracts";
import type { DraftProblem } from "@z8x/core/references";
import { Info, SlidersHorizontal, X } from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
  DialogTitle,
} from "../../components/ui/dialog";
import { textOfAnswer, textOfMissing } from "../../credentials/login-answers";
import { loginAddress } from "../../credentials/requests";
import { StepIcon } from "../step-icon";
import type { StepPanelProps } from "../step-panel-props";
import "./panel.css";
import "./parts.css";
import { Account } from "./account";
import {
  type Form,
  type FormProblem,
  messagesIn,
  openForm,
  placesOf,
  problemsInForm,
  saveForm,
  shownSettings,
  sortProblems,
} from "./form";
import { FormProvider } from "./google/form-context";
import { formSettingsOf } from "./google/seen-form";
import { Help, HelpLayer, showProblem } from "./help";
import { Done } from "./lists";
import { Messages, problemIn } from "./message";
import { NextRuns } from "./next-times";
import { PanelProvider } from "./panel-context";
import { PopUp } from "./pop-up";
import { checkStep } from "./requests";
import { inOptions, isChanged, SettingsForm } from "./settings-form";
import { columnsToChoose, missingIn } from "./sheet/missing-columns";
import { RowPreview } from "./sheet/row-preview";
import { SheetProvider } from "./sheet/sheet-context";
import { seenIn, tableSettingsOf } from "./sheet/table-settings";
import {
  cardOf,
  OPTIONS,
  SideContext,
  SidePanel,
  titleOfCard,
} from "./side-panel";
import { StepTitle } from "./step-title";
import { TitleMenu, titleSettingOf } from "./title-menu";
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
  const [connectionId, setConnectionId] = useState(
    returned?.connectionId ?? opened.connectionId,
  );
  const account = useAccount(node.connection, connectionId, setConnectionId);
  const [form, setForm] = useState(opened.form);
  // What is missing in a new step is said when it is saved, not at once.
  const [problems, setProblems] = useState<
    (FormProblem & Partial<DraftProblem>)[]
  >(() =>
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
  /** Where the account is drawn. */
  const [header, setHeader] = useState<HTMLDivElement | null>(null);
  /** Where the cards beside the panel are drawn. */
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const closePicker = useRef<(() => void) | null>(null);
  const options = inOptions(node.input, form);
  /** The card in which a message is shown, or null if that is the panel itself. */
  const cardWith = ({ setting }: FormProblem): string | null => {
    const [name = "", index] = setting?.split(".") ?? [];
    const found = shownSettings(node.input, form).find(
      (one) => one.name === name,
    );
    if (!found) return null;
    const { field } = found;
    if (field.card !== undefined) return cardOf(field.card);
    if (options.some((one) => one.name === name)) return OPTIONS;
    return field.kind === "list" && field.inCards && index !== undefined
      ? `${name}.${index}`
      : null;
  };
  const firstCardWith = (found: FormProblem[]): string | null =>
    found.map(cardWith).find((card) => card !== null) ?? null;
  // A message must never stay out of sight.
  const [side, setSide] = useState(() => firstCardWith(problems));
  const isInOptions =
    options.length > 0 && (side === OPTIONS || titleOfCard(side) !== null);
  /** Where to look for what is wrong. A new one each time something was refused. */
  const [wrongIn, setWrongIn] = useState(() =>
    problems.length > 0 ? { card: firstCardWith(problems) } : null,
  );
  const saveRef = useRef<HTMLDivElement>(null);
  const optionsButton = useRef<HTMLButtonElement>(null);
  /** What opened the card, which gets the focus back. */
  const opener = useRef<HTMLElement | null>(null);
  const open = useCallback((card: string | null) => {
    if (card === null) {
      const { current } = opener;
      (current?.isConnected && !current.closest(".step-side")
        ? current
        : optionsButton.current
      )?.focus();
    } else if (document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement;
    }
    setSide(card);
  }, []);
  /** Closes the card beside the panel, if there is one, instead of the panel. */
  const closeSideFirst = (event: Event) => {
    const closeSide =
      closePicker.current ??
      (titleOfCard(side) !== null
        ? () => open(OPTIONS)
        : side !== null
          ? () => open(null)
          : null);
    if (!closeSide) return;
    event.preventDefault();
    closeSide();
  };
  const sideContext = useMemo(
    () => ({ host, onEscape: closePicker, opened: side, open }),
    [host, side, open],
  );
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
  /** The settings of a chosen spreadsheet or form. */
  const file = useMemo(
    () => table ?? formSettingsOf(node.input),
    [table, node.input],
  );
  /** What the panel saw by itself is no change of the person. */
  const typed = ({ values, hidden }: Form) => ({
    values,
    hidden: file ? { ...hidden, [file.seen]: null } : hidden,
  });
  const hasChanges =
    JSON.stringify([name, connectionId, typed(form)]) !==
    JSON.stringify([opened.name, opened.connectionId, typed(opened.form)]);

  /** The form as it is now, also for what was started before. */
  const latest = useRef(form);

  const change = (next: Form, ...changed: string[]) => {
    latest.current = next;
    setForm(next);
    setFailure(null);
    // Said about what was there before.
    setProblems((now) =>
      now.filter(
        ({ setting }) =>
          setting !== null &&
          !changed.some(
            (place) => setting === place || setting.startsWith(`${place}.`),
          ),
      ),
    );
  };

  /**
   * Another tab, or other columns or questions, make the last check old. They mend
   * no reference.
   */
  const changeByFile = (next: Form, isOther: boolean) => {
    latest.current = next;
    setForm(next);
    if (!isOther) return;
    setFailure(null);
    setProblems((now) =>
      now.filter(
        ({ setting, kind }) =>
          kind === "reference" &&
          setting !== file?.file &&
          setting !== table?.tab,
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
    setProblems(found);
    const card = firstCardWith(found);
    setSide(card);
    setWrongIn({ card });
  };
  // Once they are on the page, the pop-up opens at the first field that is wrong, or
  // else at “Save”.
  useEffect(() => {
    if (wrongIn === null || (wrongIn.card !== null && !host)) return;
    const first = (
      wrongIn.card === null ? contentRef.current : host
    )?.querySelector("[data-problem]");
    // A group of fields may say which of them it is.
    const field =
      first?.querySelector("[data-problem]") ?? first ?? saveRef.current;
    field?.scrollIntoView({ block: "center" });
    showProblem(field);
  }, [wrongIn, host]);
  useEffect(() => {
    if (failure !== null) showProblem(saveRef.current);
  }, [failure]);

  const close = () => {
    tries.current++;
    setIsSaving(false);
    if (hasChanges) setLeavingFor("canvas");
    else onClose();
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
        <p role="alert" className="text-destructive text-sm">
          {loginProblem}
        </p>
      ) : null}
      <Account
        header={header}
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
    const found = problemsInForm(node.input, form);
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
    // with them. Those that were seen before may be old.
    do {
      await reading.current;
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
    } while (latest.current !== checked || reading.current);
    setIsSaving(false);
    // A form that is inert loses the focus.
    requestAnimationFrame(() => {
      if (focused instanceof HTMLElement)
        focused.focus({ preventScroll: true });
    });
    if ("problem" in answer) return setFailure(answer.problem);
    if (answer.problems.length > 0) return refuse(answer.problems);
    onSave({
      name,
      settings,
      connectionId: account?.connectionId ?? connectionId,
    });
    onClose();
  };

  const titleSetting = titleSettingOf(node.input);
  // Until a row with names is found, there is nothing that could be saved.
  const hasNoColumns =
    table !== null && seenIn(form.hidden[table.seen])?.columns?.length === 0;
  const card = titleOfCard(side);
  const hasChangedOptions = options.some((setting) =>
    isChanged(setting, form.values[setting.name]),
  );
  /** What is wrong in Options, for its button while nobody sees them. */
  const inOptionsNow = isInOptions
    ? []
    : [
        ...options.flatMap(({ name }) => messagesIn(sorted, name)),
        ...(table
          ? missingIn(options, form, {
              columns: columnsToChoose(node.input, form),
              headingRow: Number(form.values[table.headingRow]),
            })
          : []),
      ];
  const optionsProblem = problemIn([...new Set(inOptionsNow)]);
  /** What belongs to no field. */
  const general = [
    ...(sorted.get(null) ?? []),
    ...(failure === null ? [] : [failure]),
  ];
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          // Not to the first button, whose help text would show at once.
          event.preventDefault();
          contentRef.current?.closest<HTMLElement>('[role="dialog"]')?.focus();
        }}
        className="step-frame"
        onPointerDownOutside={closeSideFirst}
        onEscapeKeyDown={closeSideFirst}
      >
        <HelpLayer />
        <div className="step-head flex items-center gap-3 border-b">
          <DialogTitle className="sr-only">{name}</DialogTitle>
          <DialogDescription className="sr-only">{node.name}</DialogDescription>
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-primary/10 text-primary">
            <StepIcon node={node} className="size-6" />
          </span>
          <div inert={isSaving} className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h2 className="wrap-anywhere font-bold text-lg leading-tight">
                {titleSetting ? (
                  <TitleMenu
                    setting={titleSetting}
                    form={form}
                    onChange={(next, changed) => {
                      // A card may belong to what the step no longer does.
                      setSide(null);
                      changeByPerson(next, changed);
                    }}
                  />
                ) : (
                  node.name
                )}
              </h2>
              <Help
                text={node.input.description || node.description}
                id="node-info"
              >
                <button
                  type="button"
                  data-help-button
                  aria-label="About this node"
                  aria-describedby="node-info"
                  className="grid size-6 place-items-center rounded text-muted-foreground hover:text-primary"
                >
                  <Info className="size-4" />
                </button>
              </Help>
            </div>
            <StepTitle name={name} usedNames={usedNames} onRename={setName} />
          </div>
          <div
            className="step-account empty:hidden"
            inert={isSaving}
            ref={setHeader}
          />
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Close"
            onClick={close}
          >
            <X />
          </Button>
        </div>
        <SideContext value={sideContext}>
          <PanelProvider
            neverFilled={node.neverFilled}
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
              className="step-body themed-scrollbar grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5 overflow-y-auto"
              id="step-settings"
            >
              {node.connection?.optional ? null : accountPart}
              {account?.hidesSettings ? null : (
                <>
                  <TriggerPart
                    start={node.start}
                    workflowId={workflowId}
                    stepId={step.id}
                  />
                  <FormProvider
                    node={node}
                    form={form}
                    onChange={changeByFile}
                    readingRef={reading}
                  >
                    <SheetProvider
                      node={node}
                      form={form}
                      onChange={changeByFile}
                      readingRef={reading}
                    >
                      <SettingsForm
                        schema={node.input}
                        form={form}
                        onChange={changeByPerson}
                        part="panel"
                      />
                      {node.start === "schedule" ? (
                        <NextRuns schema={node.input} form={form} />
                      ) : null}
                      {node.connection?.optional ? accountPart : null}

                      {isInOptions && !hasNoColumns ? (
                        <SidePanel
                          key={side}
                          title={card ?? "Options"}
                          onBack={
                            card === null ? undefined : () => open(OPTIONS)
                          }
                          onClose={() => open(null)}
                          foot={
                            card === null ? null : (
                              <Done onClick={() => open(OPTIONS)} />
                            )
                          }
                        >
                          <div className="option-settings">
                            <SettingsForm
                              schema={node.input}
                              form={form}
                              onChange={changeByPerson}
                              part={card === null ? "options" : { card }}
                            />
                          </div>
                        </SidePanel>
                      ) : null}
                    </SheetProvider>
                  </FormProvider>
                </>
              )}
            </form>
            <div className="step-foot flex shrink-0 items-center gap-2 border-t">
              {!account?.hidesSettings &&
              !hasNoColumns &&
              options.length > 0 ? (
                <div data-problem={optionsProblem}>
                  <Button
                    ref={optionsButton}
                    type="button"
                    variant="outline"
                    aria-label="Options"
                    aria-invalid={optionsProblem !== undefined}
                    aria-describedby={
                      optionsProblem ? "options-problems" : undefined
                    }
                    aria-description={
                      hasChangedOptions ? "Some were changed" : undefined
                    }
                    aria-pressed={isInOptions}
                    disabled={isSaving}
                    onClick={() => open(isInOptions ? null : OPTIONS)}
                  >
                    <SlidersHorizontal /> Options
                    {hasChangedOptions ? (
                      <span
                        className="size-1.5 rounded-full bg-primary"
                        title="Changed"
                      />
                    ) : null}
                  </Button>
                  <PopUp problem={optionsProblem} />
                  <Messages
                    id="options-problems"
                    messages={optionsProblem ? [optionsProblem] : []}
                  />
                </div>
              ) : null}
              {account?.hidesSettings ? null : (
                <RowPreview node={node} form={form} disabled={isSaving} />
              )}
              <Button
                type="button"
                variant="ghost"
                className="ml-auto text-muted-foreground"
                onClick={close}
              >
                Cancel
              </Button>
              {account?.hidesSettings ? null : (
                <div
                  ref={saveRef}
                  className="relative"
                  data-problem={problemIn(general)}
                >
                  <Button
                    form="step-settings"
                    type="submit"
                    disabled={isSaving || hasNoColumns}
                    className="min-w-20"
                    aria-describedby={
                      general.length > 0 ? "step-problems" : undefined
                    }
                  >
                    Save
                  </Button>
                  <Messages id="step-problems" messages={general} />
                </div>
              )}
            </div>
            <div
              inert={isSaving}
              ref={setHost}
              className="step-sides empty:hidden"
            />
          </PanelProvider>
        </SideContext>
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
