import type { FoundForm, WorkflowStep } from "@z8x/core/contracts";
import type { NodeDescription, SeenForm } from "@z8x/core/node-format";
import { useEffect, useMemo, useState } from "react";
import { formSettingsOf, seenAfter, seenFormIn } from "../google/seen-form";
import { readTable, type WantedTable } from "../requests";

type Earlier = { step: WorkflowStep; node: NodeDescription };

/**
 * The earlier steps, with the questions that their forms have now. Somebody may
 * have added or deleted one since the trigger was saved. Until Google has answered,
 * and if it does not, they have those that were saved.
 */
export function useFreshForms(earlierSteps: Earlier[]): Earlier[] {
  const [fresh, setFresh] = useState<Record<string, FoundForm>>({});
  const wanted = JSON.stringify(
    earlierSteps.flatMap(({ step, node }): [string, WantedTable][] => {
      const { type, version, connectionId, settings } = step;
      const names = formSettingsOf(node.input);
      const file = names && settings[names.file];
      if (typeof file !== "string" || file === "" || !connectionId) return [];
      const asked = { type, version, connectionId, file };
      return [[step.id, { ...asked, tab: null, headingRow: 1 }]];
    }),
  );
  useEffect(() => {
    let isOpen = true;
    for (const [stepId, one] of JSON.parse(wanted) as [string, WantedTable][]) {
      readTable<FoundForm>(one).then((found) => {
        if (!isOpen || "problem" in found) return;
        setFresh((now) => ({ ...now, [stepId]: found }));
      });
    }
    return () => {
      isOpen = false;
    };
  }, [wanted]);

  return useMemo(
    () =>
      earlierSteps.map((earlier) => {
        const { step, node } = earlier;
        const found = fresh[step.id];
        const names = formSettingsOf(node.input);
        if (!found || !names) return earlier;
        const seen: SeenForm = seenAfter(
          seenFormIn(step.settings[names.seen]),
          found,
          step.connectionId ?? "",
        );
        const settings = { ...step.settings, [names.seen]: { ...seen } };
        return { node, step: { ...step, settings } };
      }),
    [earlierSteps, fresh],
  );
}
