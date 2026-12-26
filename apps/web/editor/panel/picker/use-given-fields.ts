import { useEffect, useState } from "react";
import { readGivenFields } from "../requests";
import type { GivenByStep } from "./given-fields";

/** What these steps gave in the latest runs. It is read once it is drawn. */
export function useGivenFields(workflowId: string, stepIds: string[]) {
  const [given, setGiven] = useState<Record<string, GivenByStep>>();
  const [problem, setProblem] = useState<string | null>(null);
  const ids = stepIds.join(" ");

  useEffect(() => {
    if (ids === "") return;
    let isOpen = true;
    readGivenFields(workflowId, ids.split(" ")).then((answer) => {
      if (!isOpen) return;
      if ("problem" in answer) setProblem(answer.problem);
      else setGiven(answer.given);
    });
    return () => {
      isOpen = false;
    };
  }, [workflowId, ids]);
  return { given, problem };
}
