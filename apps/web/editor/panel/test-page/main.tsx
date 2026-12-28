import type { WorkflowStep } from "@z8x/core/contracts";
import type { NodeDescription } from "@z8x/core/node-format";
import type { DraftProblem } from "@z8x/core/references";
import { DynamicIcon, type IconName } from "lucide-react/dynamic";
import { type ReactNode, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "../../../components/theme-provider";
import { Toasts } from "../../../components/toasts";
import { Button } from "../../../components/ui/button";
import { EditorContext, type EditorContextValue } from "../../editor-context";
import type { StepPanelProps } from "../../step-panel-props";
import { StepPanel } from "../step-panel";
import "../../../app/globals.css";

/**
 * A page with nothing but the settings panels, for building and testing them. No
 * route of the web app leads here, so it is not in the production build.
 * `tests/browser/panel-page.ts` serves it.
 */
declare global {
  interface Window {
    /** Every node, put here by the server of this page. */
    nodes: NodeDescription[];
    /** Set by a test before the page loads. */
    panelTest?: {
      workflowId?: string;
      /** In the order they run. Each one follows all the ones before it. */
      steps?: WorkflowStep[];
      nodes?: NodeDescription[];
      problems?: DraftProblem[];
      returned?: StepPanelProps["returned"];
    };
  }
}

const NO_WORKFLOW = "00000000-0000-0000-0000-000000000000";
const {
  workflowId = NO_WORKFLOW,
  problems = [],
  returned = null,
  ...test
} = window.panelTest ?? {};
const nodes = [...window.nodes, ...(test.nodes ?? [])];

/** The panel uses nothing else of the editor. */
const editor = { iconOf, nodeOf } as unknown as EditorContextValue;

function nodeOf(step: { type: string; version: number }) {
  return nodes.find(
    ({ type, version }) => type === step.type && version === step.version,
  );
}

function iconOf(step: { type: string; version: number }): ReactNode {
  const node = nodeOf(step);
  if (!node) return null;
  return node.icon.endsWith(".svg") ? (
    // biome-ignore lint/performance/noImgElement: only for tests
    <img
      src={`/logos/${node.icon}`}
      alt=""
      className="size-full object-contain"
    />
  ) : (
    <DynamicIcon name={node.icon as IconName} className="size-full" />
  );
}

const oneOfEach = (): WorkflowStep[] =>
  nodes.map(({ type, version }) => ({
    id: `id-of-${type}`,
    name: `${type.toUpperCase().replaceAll("-", "_")}_1`,
    type,
    version,
    connectionId: null,
    settings: {},
  }));

function Page() {
  const [steps, setSteps] = useState(test.steps ?? oneOfEach);
  const [openId, setOpenId] = useState<string | null>(null);
  const withNodes = steps.flatMap((step) => {
    const node = nodes.find(
      ({ type, version }) => type === step.type && version === step.version,
    );
    return node ? { step, node } : [];
  });
  const at = withNodes.findIndex(({ step }) => step.id === openId);
  const open = withNodes[at];
  return (
    <main className="flex flex-wrap gap-2 p-4">
      {steps.map(({ id, name }) => (
        <Button key={id} variant="outline" onClick={() => setOpenId(id)}>
          Open {name}
        </Button>
      ))}
      <output data-testid="steps" className="hidden">
        {JSON.stringify(steps)}
      </output>
      {open ? (
        <StepPanel
          key={open.step.id}
          {...open}
          earlierSteps={withNodes.slice(0, at)}
          usedNames={steps.map(({ name }) => name)}
          problems={problems}
          workflowId={workflowId}
          onSave={(change, follow) =>
            setSteps((now) => {
              const steps = now.map((step) =>
                step.id === openId ? { ...step, ...change } : step,
              );
              const draft = { inputs: [], lines: [], steps };
              return follow?.(draft)?.steps ?? steps;
            })
          }
          onClose={() => setOpenId(null)}
          saveDraft={async () => true}
          returned={returned}
        />
      ) : null}
    </main>
  );
}

const root = document.getElementById("page");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider>
        <EditorContext value={editor}>
          <Page />
        </EditorContext>
        <Toasts />
      </ThemeProvider>
    </StrictMode>,
  );
}
