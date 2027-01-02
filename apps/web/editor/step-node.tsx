"use client";

import {
  Handle,
  type NodeProps,
  Position,
  useNodeConnections,
  useStore,
  useStoreApi,
  useUpdateNodeInternals,
} from "@xyflow/react";
import { PlusIcon, TriangleAlertIcon, ZapIcon } from "lucide-react";
import {
  memo,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { useEditor } from "./editor-context";
import { MIDDLE, SHAPE_LEFT, SHAPE_TOP, WAY_OUT } from "./lib/canvas-metrics";
import type { StepNode } from "./lib/draft";
import { kindOf } from "./lib/kind";
import { shownName, WIDE_NAME } from "./lib/shown-name";
import { useValue } from "./lib/value";
import { listHeight, shapeOf, type Way, wayOffset, waysOf } from "./lib/ways";
import { outcomeOf, SelectedBadge, StatusBadge } from "./status-badge";
import { StepIcon } from "./step-icon";
import { ListShape, StepShape } from "./step-shape";
import type { StepState } from "./step-states";

type Shown = Pick<NodeProps<StepNode>, "id" | "data">;

/**
 * Draws every step, whatever its node, from the node's description. It must not
 * watch anything that changes while a step is dragged, selected or pointed at:
 * `canvas.css` shows those.
 */
export const StepNodeView = memo(
  function StepNodeView({ id, data }: NodeProps<StepNode>) {
    const { session, stepStates, nodeOf, openStep } = useEditor();
    const status = useValue(stepStates, (states) => states[id] ?? "initial");
    const problems = useValue(session.check, (check) => check.problemsOf[id]);
    const { ways, lines } = useWays({ id, data });
    const node = nodeOf(data);
    const isStart = Boolean(node?.start);
    const shape = shapeOf(ways);
    const isList = shape === "list";
    const name = shownName(data.name);
    const kind = node ? kindOf(node, data.settings) : data.type;
    // What goes on in a run is newer than what was found when it was saved.
    const isBusy = ["loading", "error", "waiting"].includes(status);

    return (
      <>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: “Edit” in the toolbar does the same for the keyboard */}
        <div
          data-slot="base-node"
          data-state={status}
          data-shape={shape}
          data-colour={node?.iconColour}
          className="step"
          style={
            isList ? { height: SHAPE_TOP * 2 + listHeight(ways) } : undefined
          }
          onDoubleClick={() => openStep.set(id)}
        >
          {isList ? (
            <>
              <ListShape
                isStart={isStart}
                height={listHeight(ways)}
                colours={ways.map(({ colour }) => colour).join()}
                downs={ways.map(({ down }) => down).join()}
              />
              <ListTexts>
                <div className="step-head-row" title={name}>
                  <StepIcon node={data} className="step-icon" />
                  <div>
                    <p className="step-name">{name}</p>
                    <Kind kind={kind} status={status} />
                  </div>
                </div>
                {ways.map((way) => (
                  <p
                    key={way.id}
                    className="step-way-row"
                    title={way.name}
                    style={{ top: SHAPE_TOP + way.down }}
                  >
                    {way.name}
                  </p>
                ))}
              </ListTexts>
            </>
          ) : (
            <>
              <StepShape isStart={isStart} isFork={shape === "fork"} />
              <StepIcon node={data} className="step-icon" />
            </>
          )}
          {isStart && (
            <span className="step-badge step-start">
              <ZapIcon />
            </span>
          )}
          {problems && !isBusy ? (
            <ProblemBadge
              label={problems.map(({ message }) => message).join("\n")}
            />
          ) : (
            <StatusBadge status={status} />
          )}
          <SelectedBadge />
          {!isStart && (
            <Handle
              type="target"
              position={Position.Left}
              className="step-handle"
              style={{ top: MIDDLE, left: isList ? SHAPE_LEFT + 5 : 13 }}
            />
          )}
          {ways.map((way, index) => (
            <WayOut
              key={way.id}
              id={id}
              stepName={name}
              way={way}
              isList={isList}
              isOpen={!lines.has(way.id)}
              top={MIDDLE + wayOffset(ways, index)}
              isLower={shape === "fork" && index === 1}
            />
          ))}
        </div>
        {!isList && (
          <StepText id={id} name={name}>
            <Kind kind={kind} status={status} />
          </StepText>
        )}
      </>
    );
  },
  (before, now) => before.id === now.id && before.data === now.data,
);

/** The ways out of a step, and those that a line leaves by. */
function useWays({ id, data }: Shown) {
  const { session, newStepBranchesOf } = useEditor();
  const branches =
    useValue(session.check, (check) => check.branches[id]) ??
    newStepBranchesOf(data);
  const connections = useNodeConnections({ id, handleType: "source" });
  const lines = new Set(
    connections.map(({ sourceHandle }) => sourceHandle ?? null),
  );
  const ways = waysOf(branches, lines, data.rows);

  // React Flow measures the points only when a step is first drawn.
  const key = JSON.stringify(ways.map(({ id, down }) => [id, down]));
  const measured = useRef(key);
  const measure = useUpdateNodeInternals();
  useEffect(() => {
    if (measured.current === key) return;
    measured.current = key;
    measure(id);
  }, [id, key, measure]);
  return { ways, lines };
}

/** Where a line begins. While there is none, a “+” asks what comes next. */
function WayOut({
  id,
  stepName,
  way,
  top,
  isList,
  isOpen,
  isLower,
}: {
  id: string;
  stepName: string;
  way: Way;
  top: number;
  isList: boolean;
  isOpen: boolean;
  isLower: boolean;
}) {
  const { insertAt, preloadInsertMenu } = useEditor();
  const label = way.name ? `${stepName}, ${way.name}` : stepName;
  return (
    <>
      <Handle
        id={way.id}
        type="source"
        position={Position.Right}
        className="step-handle"
        style={{ top, right: isList ? 2 : MIDDLE - WAY_OUT }}
      />
      {isOpen && (
        <div
          className="open-end"
          data-way={way.colour}
          data-lower={isLower || undefined}
          style={{ top }}
        >
          <span className="open-line">
            {way.name && !isList && (
              <span className="way-name">{way.name}</span>
            )}
          </span>
          <button
            type="button"
            aria-label={`Add a step after ${label}`}
            className="nodrag nopan open-plus"
            onPointerEnter={preloadInsertMenu}
            onFocus={preloadInsertMenu}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              const { left, width, bottom } =
                event.currentTarget.getBoundingClientRect();
              insertAt.set({
                from: { id, branch: way.id },
                x: left + width / 2,
                y: bottom,
              });
            }}
          >
            <PlusIcon />
          </button>
        </div>
      )}
    </>
  );
}

/** What a name is at least on the screen, and what it is at 100%. */
const SMALLEST = 10 / 13;
/** With more, hardly a word would fit in a line. */
const MOST = 1.8;
/** In a list, more would not fit in a row. */
const MOST_IN_LIST = 1.6;

/**
 * Texts do not get too small to read when the canvas is made smaller. They are
 * changed without a redraw, and each by itself: a variable on the canvas would make
 * the browser style everything again. `resize` must stay the same function.
 */
function useTextScale(
  most: number,
  resize: (style: CSSStyleDeclaration, scale: number) => void,
) {
  const element = useRef<HTMLDivElement>(null);
  const store = useStoreApi();
  useLayoutEffect(() => {
    let last = 1;
    const follow = () => {
      const wanted = SMALLEST / store.getState().transform[2];
      const scale = Math.min(most, Math.max(1, Math.ceil(wanted * 20) / 20));
      const style = element.current?.style;
      if (scale === last || !style) return;
      last = scale;
      resize(style, scale);
    };
    follow();
    return store.subscribe(follow);
  }, [store, most, resize]);
  return element;
}

const resizeList = (style: CSSStyleDeclaration, scale: number) =>
  style.setProperty("--text-scale", `${scale}`);

function ListTexts({ children }: { children: ReactNode }) {
  return <div ref={useTextScale(MOST_IN_LIST, resizeList)}>{children}</div>;
}

function resizeName(style: CSSStyleDeclaration, scale: number) {
  style.transform = `translateX(-50%) scale(${scale})`;
  // In larger steps, because the browser has to break the lines again.
  const width = WIDE_NAME / (Math.floor(scale * 8) / 8);
  // A variable would take the browser much longer.
  style.maxWidth = scale > 1 ? `${width}px` : "";
}

function resizeWideName(style: CSSStyleDeclaration, scale: number) {
  resizeName(style, scale);
  style.maxWidth = "";
}

function StepText({
  id,
  name,
  children,
}: {
  id: string;
  name: string;
  children: ReactNode;
}) {
  const isBesideList = useStore(({ connectionLookup, nodeLookup }) => {
    for (const { source } of connectionLookup.get(`${id}-target`)?.values() ??
      []) {
      if (nodeLookup.get(source)?.data.rows) return true;
    }
    return false;
  });
  const element = useTextScale(
    MOST,
    isBesideList ? resizeWideName : resizeName,
  );
  return (
    <div
      ref={element}
      className="step-text"
      data-wide={isBesideList || undefined}
    >
      <p className="step-name" title={name}>
        {name}
      </p>
      {children}
    </div>
  );
}

/** What the step does. While the canvas shows a run, `canvas.css` shows the other. */
const Kind = ({ kind, status }: { kind: string; status: StepState }) => (
  <>
    <p className="step-kind">{kind}</p>
    <p aria-hidden className="step-outcome" data-state={status}>
      {outcomeOf(status)}
    </p>
  </>
);

const ProblemBadge = ({ label }: { label: string }) => (
  <span
    role="img"
    title={label}
    aria-label={label}
    className="step-badge step-problem"
  >
    <TriangleAlertIcon />
  </span>
);
