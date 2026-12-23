"use client";

import type { WorkflowStep } from "@z8x/core/contracts";
import type { NodeDescription } from "@z8x/core/node-format";
import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { GivenByStep } from "./picker/given-fields";
import { type PickerSource, pickerSources } from "./picker/picker-sources";
import { readGivenFields } from "./requests";
import type { AccountState } from "./use-account";

interface Panel {
  /** What the variable picker offers. */
  sources: PickerSource[];
  /** Why the picker shows less than it could, or null. */
  sourcesProblem: string | null;
  /** Messages by the place of the field they belong to. */
  problems: Map<string | null, string[]>;
  /** Null for a node that needs none. */
  account: AccountState | null;
}

const PanelContext = createContext<Panel>({
  sources: [],
  sourcesProblem: null,
  problems: new Map(),
  account: null,
});

export const usePanel = () => use(PanelContext);

/** The messages to show under one field. */
export const useProblems = (place: string): string[] =>
  usePanel().problems.get(place) ?? [];

/** What every field of the panel shares. Reads the latest runs when it opens. */
export function PanelProvider({
  workflowId,
  earlierSteps,
  problems,
  account,
  children,
}: {
  workflowId: string;
  earlierSteps: { step: WorkflowStep; node: NodeDescription }[];
  problems: Map<string | null, string[]>;
  account: AccountState | null;
  children: ReactNode;
}) {
  const [given, setGiven] = useState<Record<string, GivenByStep>>();
  const [sourcesProblem, setSourcesProblem] = useState<string | null>(null);
  const stepIds = earlierSteps.map(({ step }) => step.id).join(" ");

  useEffect(() => {
    if (stepIds === "") return;
    let isOpen = true;
    readGivenFields(workflowId, stepIds.split(" ")).then((answer) => {
      if (!isOpen) return;
      if ("problem" in answer) setSourcesProblem(answer.problem);
      else setGiven(answer.given);
    });
    return () => {
      isOpen = false;
    };
  }, [workflowId, stepIds]);

  const sources = useMemo(
    () => pickerSources(earlierSteps, given),
    [earlierSteps, given],
  );
  const panel = useMemo(
    () => ({ sources, sourcesProblem, problems, account }),
    [sources, sourcesProblem, problems, account],
  );
  return <PanelContext value={panel}>{children}</PanelContext>;
}
