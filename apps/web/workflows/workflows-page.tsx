"use client";

import { CopyIcon, PlusIcon, WorkflowIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  EmptyView,
  EntityContainer,
  EntityItem,
  EntityPagination,
  EntitySearch,
} from "../components/entity-components";
import { toast } from "../components/toast";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { DropdownMenuItem } from "../components/ui/dropdown-menu";
import { DashboardButton } from "../dashboard/dashboard-button";
import { useChange } from "../lib/use-change";
import { copyWorkflowAction, deleteWorkflowAction } from "./actions";
import { CopyNoticeDialog, isCopyNoticeHidden } from "./copy-notice-dialog";
import { CreateWorkflowDialog } from "./create-workflow-dialog";
import { DeleteWorkflowDialog } from "./delete-workflow-dialog";

export interface ListedWorkflow {
  id: string;
  name: string;
  isPublished: boolean;
  /** Such as “5 minutes ago”. */
  created: string;
  updated: string;
}

const SEARCH_DELAY_MS = 500;

export function WorkflowsPage({
  workflows,
  search,
  page,
  pages,
}: {
  workflows: ListedWorkflow[];
  search: string;
  page: number;
  pages: number;
}) {
  const router = useRouter();
  const [isLoading, startLoading] = useTransition();
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const show = (asked: { search: string; page: number }) => {
    const query = new URLSearchParams();
    if (asked.search) query.set("search", asked.search);
    if (asked.page > 1) query.set("page", String(asked.page));
    startLoading(() => router.replace(`/workflows?${query}`));
  };

  return (
    <EntityContainer
      search={
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            className="rounded-md px-5"
            onClick={() => setIsCreateOpen(true)}
          >
            <PlusIcon className="size-4" />
            New workflow
          </Button>
          <WorkflowsSearch
            search={search}
            onSearch={(typed) => show({ search: typed, page: 1 })}
          />
        </div>
      }
      pagination={
        <EntityPagination
          page={page}
          pages={pages}
          disabled={isLoading}
          onPageChange={(next) => show({ search, page: next })}
        />
      }
    >
      <CreateWorkflowDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
      />
      {workflows.length > 0 ? (
        <WorkflowsList workflows={workflows} />
      ) : search ? (
        <EmptyView message={`No workflow has “${search}” in its name.`} />
      ) : (
        <EmptyView
          onNew={() => setIsCreateOpen(true)}
          message="You haven't created any workflows yet. Get started by creating your first workflow"
        />
      )}
    </EntityContainer>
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

function WorkflowsList({ workflows }: { workflows: ListedWorkflow[] }) {
  const [copying, setCopying] = useState<ListedWorkflow | null>(null);
  const [deleting, setDeleting] = useState<ListedWorkflow | null>(null);
  const copy = useChange();
  const remove = useChange();

  const runCopy = (workflow: ListedWorkflow) =>
    copy.run(
      () => copyWorkflowAction(workflow.id),
      ({ name }) => {
        toast.success(`Copied to "${name}"`);
        setCopying(null);
      },
    );

  const runDelete = (workflow: ListedWorkflow) =>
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
      <DeleteWorkflowDialog
        workflow={deleting}
        isDeleting={remove.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={runDelete}
      />
      <div className="flex flex-col gap-y-3.5">
        {workflows.map((workflow) => (
          <EntityItem
            key={workflow.id}
            href={`/workflows/${workflow.id}`}
            title={workflow.name}
            titleBadge={
              !workflow.isPublished && (
                <Badge
                  variant="outline"
                  className="shrink-0 text-xs font-normal"
                >
                  Not published
                </Badge>
              )
            }
            subtitle={
              <>
                Updated {workflow.updated} &bull; Created {workflow.created}
              </>
            }
            image={
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                <WorkflowIcon className="size-5 text-muted-foreground" />
              </div>
            }
            button={
              <DashboardButton
                workflowId={workflow.id}
                of={workflow.name}
                nameClassName="max-sm:sr-only"
              />
            }
            menuItems={
              <DropdownMenuItem
                disabled={copy.isPending}
                onClick={() =>
                  isCopyNoticeHidden()
                    ? runCopy(workflow)
                    : setCopying(workflow)
                }
              >
                <CopyIcon className="size-4" />
                Copy
              </DropdownMenuItem>
            }
            onRemove={() => setDeleting(workflow)}
            isRemoving={remove.isPending && deleting?.id === workflow.id}
          />
        ))}
      </div>
    </>
  );
}
