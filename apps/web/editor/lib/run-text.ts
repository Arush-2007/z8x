import type { RunView, StepLine } from "../../runs/run-view";
import { shownName } from "./shown-name";

export interface RunText {
  look: "running" | "paused" | "done" | "warning" | "failed";
  title: string;
  text: string;
  /** Where something went wrong. */
  step?: StepLine | undefined;
}

type Told = Pick<
  RunView,
  | "name"
  | "status"
  | "steps"
  | "note"
  | "isStopping"
  | "needsSignIn"
  | "question"
  | "duration"
>;

/** What the canvas says about the run that it shows. */
export function runText(run: Told): RunText {
  const { name, status, steps, note, duration } = run;
  const at = (state: StepLine["state"]) =>
    steps.findLast((step) => step.state === state);
  switch (status) {
    case "running":
    case "queued": {
      const step = at("loading");
      return {
        look: "running",
        title: `${name} is running`,
        text: run.isStopping
          ? "It stops after this step."
          : (note ?? (step ? `Now at ${quoted(step)}` : "It goes on soon.")),
      };
    }
    case "waiting": {
      const step = at("waiting");
      return {
        look: "paused",
        title: `${name} waits${step ? ` at ${quoted(step)}` : ""}`,
        text: run.question ? "It goes on when somebody answers." : (note ?? ""),
      };
    }
    case "paused": {
      const step = at("error") ?? at("waiting");
      return {
        look: "warning",
        title: `${name} is paused${step ? ` at ${quoted(step)}` : ""}`,
        text: run.needsSignIn
          ? "A login has expired. Log in again on the page Credentials, and then try the run again."
          : (step?.error ?? note ?? "Open the run to see what it needs."),
        step,
      };
    }
    case "failed": {
      const step = at("error");
      return {
        look: "failed",
        title: `${name} stopped${step ? ` at ${quoted(step)}` : ""}`,
        text: step?.error ?? "",
        step,
      };
    }
    case "done_with_errors": {
      const step = steps.find(({ hasFailedItems }) => hasFailedItems);
      return {
        look: "warning",
        title: `${name} is done, with errors${step ? ` at ${quoted(step)}` : ""}`,
        text: step?.error ?? "",
        step,
      };
    }
    case "stopped":
      return { look: "paused", title: `${name} was stopped`, text: note ?? "" };
    default:
      return {
        look: "done",
        title: `${name} is done`,
        text: duration ? `It took ${duration}.` : "",
      };
  }
}

const quoted = ({ name }: StepLine) => `“${shownName(name)}”`;
