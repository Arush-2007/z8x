"use client";

import type {
  KeptEvents,
  PauseState,
  ResumeChoice,
  ResumePlan,
} from "@z8x/adapters/postgres";
import { type ReactNode, useState } from "react";
import { later } from "../../components/later";
import { toast } from "../../components/toast";
import { useChange } from "../../lib/use-change";
import { pauseAction, planResumeAction, resumeAction } from "./actions";
import type { Waiting } from "./pause-dialog";
import { cancelledText, runs } from "./texts";

const PauseDialog = later(() =>
  import("./pause-dialog").then((loaded) => loaded.PauseDialog),
);
const ResumeDialog = later(() =>
  import("./resume-dialog").then((loaded) => loaded.ResumeDialog),
);

type Question =
  { kind: "pause" } | { kind: "resume"; plan: ResumePlan; isChanged: boolean };

/** Pausing and resuming one workflow, with what has to be asked first. */
export function usePausing({
  workflowId,
  hasChanges,
  onChanged,
}: {
  workflowId: string;
  /** Its draft has changes that are not published. */
  hasChanges: boolean;
  /** Also if somebody else had resumed it already. */
  onChanged: (changed: {
    pause: PauseState;
    events: KeptEvents | null;
  }) => void;
}): {
  isPending: boolean;
  askToPause: () => void;
  /** Resumes at once if there is nothing to decide. */
  askToResume: () => void;
  /** The open question. Draw it anywhere. */
  question: ReactNode;
} {
  const [question, setQuestion] = useState<Question | null>(null);
  const { isPending, run } = useChange();
  const close = () => setQuestion(null);

  const pause = (waiting: Waiting) =>
    run(
      () => pauseAction(workflowId, waiting),
      ({ cancelled, ...changed }) => {
        onChanged(changed);
        toast.success(
          [
            "Workflow paused.",
            ...(cancelled ? [cancelledText(cancelled)] : []),
          ].join(" "),
        );
        close();
      },
    );

  const resumeWith = async (choice: ResumeChoice) => {
    const answer = await resumeAction(workflowId, choice);
    if ("problem" in answer) return answer;
    if (answer.result === "changed") {
      setQuestion({ kind: "resume", plan: answer.plan, isChanged: true });
      return {};
    }
    onChanged(answer);
    if (answer.result === "not-paused") {
      toast.info("Somebody else has already resumed this workflow.");
    } else {
      const { continued, cancelled } = answer;
      toast.success(
        [
          "Workflow resumed.",
          ...(continued > 0
            ? [`${runs(continued)} ${continued === 1 ? "goes" : "go"} on.`]
            : []),
          ...(cancelled > 0 ? [`${runs(cancelled)} cancelled.`] : []),
        ].join(" "),
      );
    }
    close();
    return {};
  };

  const askToResume = () =>
    run(
      async () => {
        const { plan } = await planResumeAction(workflowId);
        if (plan && (plan.held > 0 || plan.busy > 0)) {
          setQuestion({ kind: "resume", plan, isChanged: false });
          return {};
        }
        return resumeWith({
          seen: plan?.seen ?? "",
          able: "continue",
          unable: "cancel",
          busy: "wait",
        });
      },
      () => {},
    );

  return {
    isPending,
    askToPause: () => setQuestion({ kind: "pause" }),
    askToResume,
    question:
      question?.kind === "pause" ? (
        <PauseDialog
          isBusy={isPending}
          onClose={close}
          onFailed={close}
          onPause={pause}
        />
      ) : question ? (
        <ResumeDialog
          plan={question.plan}
          isChanged={question.isChanged}
          workflowId={workflowId}
          onPlan={(plan) =>
            setQuestion((now) =>
              now?.kind === "resume" ? { ...now, plan } : now,
            )
          }
          hasChanges={hasChanges}
          isBusy={isPending}
          onClose={close}
          onFailed={close}
          onResume={(choice) =>
            run(
              () => resumeWith(choice),
              () => {},
            )
          }
        />
      ) : null,
  };
}
