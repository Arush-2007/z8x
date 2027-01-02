"use client";

import type { WorkflowStep } from "@z8x/core/contracts";
import type { NodeDescription } from "@z8x/core/node-format";
import { createContext, type ReactNode, use, useMemo } from "react";
import { type PickerSource, pickerSources } from "./picker/picker-sources";
import { useFreshForms } from "./picker/use-fresh-forms";
import { useGivenFields } from "./picker/use-given-fields";
import type { AccountState } from "./use-account";

interface Panel {
  neverFilled: string[];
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
  neverFilled: [],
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
  neverFilled,
  workflowId,
  earlierSteps,
  problems,
  account,
  children,
}: {
  neverFilled: string[];
  workflowId: string;
  earlierSteps: { step: WorkflowStep; node: NodeDescription }[];
  problems: Map<string | null, string[]>;
  account: AccountState | null;
  children: ReactNode;
}) {
  const { given, problem: sourcesProblem } = useGivenFields(
    workflowId,
    earlierSteps.map(({ step }) => step.id),
  );

  const freshSteps = useFreshForms(earlierSteps);
  const sources = useMemo(
    () => pickerSources(freshSteps, given),
    [freshSteps, given],
  );
  const panel = useMemo(
    () => ({ neverFilled, sources, sourcesProblem, problems, account }),
    [neverFilled, sources, sourcesProblem, problems, account],
  );
  return <PanelContext value={panel}>{children}</PanelContext>;
}
