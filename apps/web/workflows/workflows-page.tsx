"use client";

import type { ListedWorkflow } from "@z8x/adapters/postgres";
import {
  ArchiveIcon,
  CalendarDaysIcon,
  ClockIcon,
  CopyIcon,
  LockIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  WorkflowIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  EmptyView,
  EntityContainer,
  EntityItem,
  EntityPagination,
  EntitySearch,
} from "../components/entity-components";
import { later } from "../components/later";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import { DropdownMenuItem } from "../components/ui/dropdown-menu";
import { dashboardOf } from "../dashboard/address";
import { DashboardButton } from "../dashboard/dashboard-button";
import { usePausing } from "../editor/pause/use-pausing";
import { useChange } from "../lib/use-change";
import { cn } from "../lib/utils";
import {
  closeWorkflowAction,
  copyWorkflowAction,
  deleteWorkflowAction,
} from "./actions";
import { type Asked, addressOfList } from "./address";
import { CloseWorkflowDialog } from "./close-workflow-dialog";
import { CopyNoticeDialog, isCopyNoticeHidden } from "./copy-notice-dialog";
import { CreateWorkflowDialog } from "./create-workflow-dialog";
import { DeleteWorkflowDialog } from "./delete-workflow-dialog";
import { StateBadge } from "./state-badge";

const ResumeChangesDialog = later(() =>
  import("./resume-changes-dialog").then(
    (loaded) => loaded.ResumeChangesDialog,
  ),
);

export interface WorkflowRow
  extends Pick<
    ListedWorkflow,
    "id" | "name" | "isPublished" | "hasChanges" | "stopped" | "isPaused"
  > {
  /** Such as “Last run 24 Dec at 08:22” or “Closed today”. */
  when: string;
  /** What a closed one did, in a few numbers. */
  numbers: ReactNode;
}

const SEARCH_DELAY_MS = 500;

export function WorkflowsPage({
  workflows,
  asked,
  pages,
  counts,
}: {
  workflows: WorkflowRow[];
  asked: Asked;
  pages: number;
  counts: { current: number; closed: number };
}) {
  const router = useRouter();
  const [isLoading, startLoading] = useTransition();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const { isClosed, search, page } = asked;

  const show = (next: Asked) =>
    startLoading(() => router.replace(addressOfList(next)));

  return (
    <EntityContainer
      header={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Workflows</h1>
          <Button onClick={() => setIsCreateOpen(true)}>
            <PlusIcon />
            New workflow
          </Button>
        </div>
      }
      search={
        <div className="flex flex-wrap-reverse items-start gap-x-6 gap-y-3 border-b">
          <nav aria-label="Workflows" className="flex gap-6">
            <Tab
              name="Current"
              count={counts.current}
              icon={<WorkflowIcon />}
              href={addressOfList({ isClosed: false, search, page: 1 })}
              isChosen={!isClosed}
            />
            <Tab
              name="Closed"
              count={counts.closed}
              icon={<ArchiveIcon />}
              href={addressOfList({ isClosed: true, search, page: 1 })}
              isChosen={isClosed}
            />
          </nav>
          <div className="ml-auto w-full pb-2.5 sm:w-72">
            <WorkflowsSearch
              search={search}
              onSearch={(typed) => show({ isClosed, search: typed, page: 1 })}
            />
          </div>
        </div>
      }
      pagination={
        <EntityPagination
          page={page}
          pages={pages}
          disabled={isLoading}
          onPageChange={(next) => show({ isClosed, search, page: next })}
        />
      }
    >
      <CreateWorkflowDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
      />
      {isClosed && (
        <p className="flex items-center gap-3 rounded-2xl border bg-muted/60 px-4 py-3.5 text-sm text-muted-foreground">
          <LockIcon className="size-4 shrink-0" />
          Closed workflows can&rsquo;t run again. You can still view their
          dashboards.
        </p>
      )}
      {workflows.length > 0 ? (
        <WorkflowsList workflows={workflows} isClosed={isClosed} />
      ) : search ? (
        <EmptyView
          message={`No ${isClosed ? "closed " : ""}workflow has “${search}” in its name.`}
        />
      ) : isClosed ? (
        <EmptyView
          title="No closed workflows"
          message="Workflows you close will appear here."
        />
      ) : (
        <EmptyView
          onNew={() => setIsCreateOpen(true)}
          message={
            counts.closed > 0
              ? "All your workflows are closed. Create a new one to get started."
              : "You haven't created any workflows yet. Get started by creating your first workflow"
          }
        />
      )}
    </EntityContainer>
  );
}

function Tab({
  name,
  count,
  icon,
  href,
  isChosen,
}: {
  name: string;
  count: number;
  icon: ReactNode;
  href: string;
  isChosen: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={isChosen ? "page" : undefined}
      className={cn(
        "-mb-px flex items-center gap-2 border-b-2 px-0.5 pt-2 pb-3 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4",
        isChosen
          ? "border-primary text-primary"
          : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      {name}
      <span
        className={cn(
          "rounded-md px-1.5 py-0.5 text-xs tabular-nums",
          isChosen ? "bg-primary/10" : "bg-muted",
        )}
      >
        {count.toLocaleString("en-IN")}
      </span>
    </Link>
  );
}

function WorkflowsSearch({
  search,
  onSearch,
}: {
  search: string;
  onSearch: (typed: string) => void;
}) {
  const [typed, setTyped] = useState(search);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastAsked = useRef(search);

  useEffect(() => {
    // Someone left the search in another way, such as with the side bar.
    if (search === lastAsked.current) return;
    lastAsked.current = search;
    setTyped(search);
  }, [search]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const change = (value: string) => {
    setTyped(value);
    clearTimeout(timer.current);
    const ask = () => {
      lastAsked.current = value;
      onSearch(value);
    };
    timer.current = setTimeout(ask, value ? SEARCH_DELAY_MS : 0);
  };

  return (
    <EntitySearch
      value={typed}
      onChange={change}
      placeholder="Search workflows"
    />
  );
}

function WorkflowsList({
  workflows,
  isClosed,
}: {
  workflows: WorkflowRow[];
  isClosed: boolean;
}) {
  const router = useRouter();
  const [copying, setCopying] = useState<WorkflowRow | null>(null);
  const [closing, setClosing] = useState<WorkflowRow | null>(null);
  const [deleting, setDeleting] = useState<WorkflowRow | null>(null);
  const copy = useChange();
  const end = useChange();
  const remove = useChange();

  const runCopy = (workflow: WorkflowRow) =>
    copy.run(
      () => copyWorkflowAction(workflow.id),
      ({ name }) => {
        toast.success(`Copied to "${name}"`);
        setCopying(null);
      },
    );

  const runClose = (workflow: WorkflowRow) =>
    end.run(
      () => closeWorkflowAction(workflow.id),
      () => {
        toast.success(`Workflow "${workflow.name}" closed`);
        setClosing(null);
        router.push(addressOfList({ isClosed: true, search: "", page: 1 }));
      },
    );

  const runDelete = (workflow: WorkflowRow) =>
    remove.run(
      () => deleteWorkflowAction(workflow.id),
      () => {
        toast.success(`Workflow "${workflow.name}" removed`);
        setDeleting(null);
      },
    );

  return (
    <>
      <CopyNoticeDialog
        workflow={copying}
        isCopying={copy.isPending}
        onClose={() => setCopying(null)}
        onConfirm={runCopy}
      />
      <CloseWorkflowDialog
        workflow={closing}
        isClosing={end.isPending}
        onClose={() => setClosing(null)}
        onConfirm={runClose}
      />
      <DeleteWorkflowDialog
        workflow={deleting}
        isDeleting={remove.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={runDelete}
      />
      <div className="flex flex-col gap-y-3.5">
        {workflows.map((workflow) => {
          const shared = {
            workflow,
            onRemove: () => setDeleting(workflow),
            isRemoving: remove.isPending && deleting?.id === workflow.id,
          };
          return isClosed ? (
            <Row
              key={workflow.id}
              {...shared}
              href={dashboardOf(workflow.id)}
              icon={<ArchiveIcon className="text-muted-foreground" />}
            />
          ) : (
            <CurrentRow
              key={workflow.id}
              {...shared}
              isCopying={copy.isPending}
              onCopy={() =>
                isCopyNoticeHidden() ? runCopy(workflow) : setCopying(workflow)
              }
              onClose={() => setClosing(workflow)}
            />
          );
        })}
      </div>
    </>
  );
}

interface RowProps {
  workflow: WorkflowRow;
  onRemove: () => void;
  isRemoving: boolean;
}

function CurrentRow({
  isCopying,
  onCopy,
  onClose,
  ...props
}: RowProps & {
  isCopying: boolean;
  onCopy: () => void;
  onClose: () => void;
}) {
  const { id, name, isPublished, isPaused, hasChanges } = props.workflow;
  const router = useRouter();
  const [isAsking, setIsAsking] = useState(false);
  const { isPending, askToPause, askToResume, question } = usePausing({
    workflowId: id,
    hasChanges: isPublished && hasChanges,
    onChanged: () => router.refresh(),
  });
  const resume = () => {
    setIsAsking(false);
    askToResume();
  };
  return (
    <>
      <Row
        {...props}
        href={`/workflows/${id}`}
        icon={<WorkflowIcon className="text-primary" />}
        menuItems={
          <>
            {isPaused ? (
              <DropdownMenuItem
                disabled={isPending}
                onClick={() =>
                  isPublished && hasChanges ? setIsAsking(true) : resume()
                }
              >
                <PlayIcon />
                Resume
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                disabled={!isPublished || isPending}
                onClick={askToPause}
              >
                <PauseIcon />
                Pause
              </DropdownMenuItem>
            )}
            <DropdownMenuItem disabled={isCopying} onClick={onCopy}>
              <CopyIcon />
              Copy
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onClose}>
              <ArchiveIcon />
              Close
            </DropdownMenuItem>
          </>
        }
      />
      {question}
      {isAsking && (
        <ResumeChangesDialog
          workflowId={id}
          name={name}
          onClose={() => setIsAsking(false)}
          onFailed={() => setIsAsking(false)}
          onResume={resume}
        />
      )}
    </>
  );
}

function Row({
  workflow,
  href,
  icon,
  menuItems,
  onRemove,
  isRemoving,
}: RowProps & { href: string; icon: ReactNode; menuItems?: ReactNode }) {
  const { id, name, stopped, when, numbers } = workflow;
  const When = stopped === "closed" ? CalendarDaysIcon : ClockIcon;
  return (
    <EntityItem
      href={href}
      title={name}
      titleBadge={<StateBadge {...workflow} />}
      subtitle={
        <>
          <When className="mr-1.5 inline size-3.5 align-[-2px]" />
          {when}
        </>
      }
      image={
        <div
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl [&_svg]:size-5",
            stopped === "closed" ? "bg-muted" : "bg-primary/10",
          )}
        >
          {icon}
        </div>
      }
      button={
        <>
          {numbers}
          <DashboardButton
            workflowId={id}
            of={name}
            nameClassName="max-sm:sr-only"
          />
        </>
      }
      menuItems={menuItems}
      onRemove={onRemove}
      isRemoving={isRemoving}
    />
  );
}
