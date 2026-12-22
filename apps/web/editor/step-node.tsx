"use client";

import {
  Handle,
  type NodeProps,
  NodeToolbar,
  Position,
  useReactFlow,
  useStore,
  useStoreApi,
  useUpdateNodeInternals,
} from "@xyflow/react";
import {
  CheckCircle2Icon,
  Loader2Icon,
  SettingsIcon,
  TrashIcon,
  TriangleAlertIcon,
} from "lucide-react";
import {
  type ComponentProps,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { Button } from "../components/ui/button";
import { useEditor } from "./editor-context";
import { NODE_LABEL_MAX_WIDTH } from "./lib/canvas-metrics";
import type { StepNode } from "./lib/draft";
import { useValue } from "./lib/value";
import { NodeStatusIndicator } from "./node-status-indicator";
import { StepIcon } from "./step-icon";

/**
 * Draws every step, whatever its node, from the node's description. It must not
 * watch anything that changes while another step is dragged.
 */
export const StepNodeView = memo(function StepNodeView({
  id,
  data,
  selected,
}: NodeProps<StepNode>) {
  const { session, stepStates, nodeOf, openStep } = useEditor();
  const status = useValue(stepStates, (states) => states[id] ?? "initial");
  const problems = useValue(session.check, (check) => check.problemsOf[id]);
  const node = nodeOf(data);
  const open = () => openStep.set(id);

  return (
    <>
      {selected && <StepToolbar id={id} onSettings={open} />}
      <NodeStatusIndicator status={status}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the gear in the toolbar does the same for the keyboard */}
        <div
          data-slot="base-node"
          data-state={status}
          className="relative size-20 rounded-2xl border border-muted-foreground bg-card text-card-foreground hover:bg-accent data-[state=skipped]:border-dashed data-[state=skipped]:text-muted-foreground/60"
          onDoubleClick={open}
        >
          {problems && (
            <WarningBadge
              label={problems.map(({ message }) => message).join("\n")}
            />
          )}
          <div className="flex size-full flex-col items-center justify-center">
            <StepIcon node={data} className="size-8 text-muted-foreground" />
            {!node?.start && (
              <StepHandle type="target" position={Position.Left} />
            )}
            <WaysOut id={id} data={data} />
          </div>
          {status === "success" && (
            <CheckCircle2Icon
              className="absolute -right-2 -bottom-2 z-10 size-[18px] fill-green-500 text-white drop-shadow-[0_1px_1.5px_rgba(0,0,0,0.35)]"
              strokeWidth={2.25}
            />
          )}
          {status === "loading" && (
            <Loader2Icon className="absolute -right-0.5 -bottom-0.5 size-2 animate-spin stroke-3 text-blue-700" />
          )}
        </div>
      </NodeStatusIndicator>
      <StepName>{data.name}</StepName>
    </>
  );
});

/**
 * The name keeps its size at every zoom, as the toolbar does. It is changed
 * without a redraw, and by itself: a variable on the canvas would make the
 * browser style everything again.
 */
function StepName({ children }: { children: string }) {
  const element = useRef<HTMLParagraphElement>(null);
  const store = useStoreApi();
  useLayoutEffect(() => {
    let last = 0;
    const resize = () => {
      const zoom = store.getState().transform[2];
      if (zoom === last) return;
      last = zoom;
      element.current?.style.setProperty("transform", nameAt(zoom));
    };
    resize();
    return store.subscribe(resize);
  }, [store]);
  return (
    <p
      ref={element}
      className="pointer-events-none absolute top-full left-1/2 w-max origin-top text-center text-[0.6rem] leading-tight font-medium break-words"
      style={{
        maxWidth: NODE_LABEL_MAX_WIDTH,
        transform: nameAt(1),
      }}
    >
      {children}
    </p>
  );
}

/** 10 pixels below the step, on the screen. */
const nameAt = (zoom: number) =>
  `translate(-50%, ${10 / zoom}px) scale(${1 / zoom})`;

function StepToolbar({
  id,
  onSettings,
}: {
  id: string;
  onSettings: () => void;
}) {
  const { deleteElements } = useReactFlow();
  const { preloadStepPanel } = useEditor();
  return (
    <NodeToolbar>
      <Button
        size="sm"
        variant="ghost"
        aria-label="Settings"
        onPointerEnter={preloadStepPanel}
        onFocus={preloadStepPanel}
        onClick={onSettings}
      >
        <SettingsIcon className="size-4" />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        aria-label="Delete"
        onClick={() => void deleteElements({ nodes: [{ id }] })}
      >
        <TrashIcon className="size-4" />
      </Button>
    </NodeToolbar>
  );
}

const WarningBadge = ({ label }: { label: string }) => (
  <span
    role="img"
    title={label}
    aria-label={label}
    className="absolute -top-2 -right-2 z-10 drop-shadow-[0_1px_1.5px_rgba(0,0,0,0.35)]"
  >
    <TriangleAlertIcon
      className="size-[18px] fill-amber-400 text-amber-950"
      strokeWidth={2.25}
    />
  </span>
);

const StepHandle = (props: ComponentProps<typeof Handle>) => (
  <Handle
    {...props}
    className="h-[11px] w-[11px] rounded-full border border-slate-300 bg-slate-100 transition dark:border-secondary dark:bg-secondary"
  />
);

/** One point for a line on the right side, or one for each branch. */
function WaysOut({ id, data }: Pick<NodeProps<StepNode>, "id" | "data">) {
  const { session, newStepBranchesOf } = useEditor();
  const branches =
    useValue(session.check, (check) => check.branches[id]) ??
    newStepBranchesOf(data);
  // A branch may be gone while a line still leaves by it. It is drawn until the
  // line is deleted, because nobody could find the line otherwise.
  const drawn = useStore(({ edges }) =>
    JSON.stringify(
      edges.flatMap(({ source, sourceHandle }) =>
        source === id && sourceHandle ? [sourceHandle] : [],
      ),
    ),
  );
  const gone = [...new Set<string>(JSON.parse(drawn))]
    .filter((branch) => !branches.some((known) => known.id === branch))
    .map((branch) => ({ id: branch, name: "Deleted" }));
  const ways = gone.length > 0 ? [...branches, ...gone] : branches;

  // React Flow measures the points only when a step is first drawn.
  const key = JSON.stringify(ways.map((way) => way.id));
  const measured = useRef(key);
  const measure = useUpdateNodeInternals();
  useEffect(() => {
    if (measured.current === key) return;
    measured.current = key;
    measure(id);
  }, [id, key, measure]);

  if (ways.length === 0) {
    return <StepHandle type="source" position={Position.Right} />;
  }
  return ways.map((way, index) => (
    <StepHandle
      key={way.id}
      id={way.id}
      type="source"
      position={Position.Right}
      style={{ top: `${((index + 1) / (ways.length + 1)) * 100}%` }}
    >
      {ways.length > 1 && (
        <span className="absolute left-3 -translate-y-1/2 whitespace-nowrap text-[10px] text-muted-foreground">
          {way.name}
        </span>
      )}
    </StepHandle>
  ));
}
