"use client";

import type { WorkflowStep } from "@z8x/core/contracts";
import type { NodeDescription } from "@z8x/core/node-format";
import { createContext, type ReactNode, use, useMemo } from "react";
import { type PickerSource, pickerSources } from "./picker/picker-sources";
import { useGivenFields } from "./picker/use-given-fields";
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
  /** Off where a setting cannot hold values of earlier steps. */
  takesReferences: boolean;
  /** Whose settings these are. */
  node: { type: string; version: number };
  /** For a field that has more to show than fits below its label. */
  page: PanelPage;
}

/** A page of one field, which stands in the place of all settings while it is open. */
export interface PanelPage {
  /** Where to put it, with `createPortal`. */
  slot: HTMLElement | null;
  /** Beside the button that saves the step, for the same. */
  footer: HTMLElement | null;
  /** The page is on the screen, and the settings are not. */
  isOpen: boolean;
  setIsOpen(isOpen: boolean): void;
  /**
   * Checks the step as it is now, and shows what is wrong below `place`.
   *
   * @param setting the whole setting, such as `rules`
   * @param place the part that must be right, such as `rules.0`
   */
  check(setting: string, place: string): Promise<PartCheck>;
}

export interface PartCheck {
  isRight: boolean;
  /** Why it could not be checked. */
  failure?: string;
}

const PanelContext = createContext<Panel>({
  sources: [],
  sourcesProblem: null,
  problems: new Map(),
  account: null,
  takesReferences: true,
  node: { type: "", version: 0 },
  page: {
    slot: null,
    footer: null,
    isOpen: false,
    setIsOpen: () => {},
    check: async () => ({ isRight: true }),
  },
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
  node: { type, version },
  page,
  children,
}: {
  workflowId: string;
  earlierSteps: { step: WorkflowStep; node: NodeDescription }[];
  problems: Map<string | null, string[]>;
  account: AccountState | null;
  node: Panel["node"];
  page: PanelPage;
  children: ReactNode;
}) {
  const { given, problem: sourcesProblem } = useGivenFields(
    workflowId,
    earlierSteps.map(({ step }) => step.id),
  );

  const sources = useMemo(
    () => pickerSources(earlierSteps, given),
    [earlierSteps, given],
  );
  const panel = useMemo(
    () => ({
      sources,
      sourcesProblem,
      problems,
      account,
      takesReferences: true,
      node: { type, version },
      page,
    }),
    [sources, sourcesProblem, problems, account, type, version, page],
  );
  return <PanelContext value={panel}>{children}</PanelContext>;
}

/** The fields in it do not offer values of earlier steps. */
export function WithoutReferences({ children }: { children: ReactNode }) {
  const panel = usePanel();
  const without = useMemo(
    () => ({ ...panel, takesReferences: false }),
    [panel],
  );
  return <PanelContext value={without}>{children}</PanelContext>;
}
