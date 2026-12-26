import type { WorkflowOfMonth } from "@z8x/adapters/postgres";
import { monthDeletedFrom, monthName } from "@z8x/core/dates";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { inFull } from "../dashboard/numbers";
import { Section } from "../dashboard/section";
import { DownloadRow } from "./download-row";

/** The spreadsheets of every workflow. The email about a month leads here. */
export function SpreadsheetsPage({
  month,
  workflows,
}: {
  month: string;
  /** Null once the month was deleted. */
  workflows: WorkflowOfMonth[] | null;
}) {
  const name = monthName(month);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <header>
        <Link
          href="/workflows"
          className="flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-4" />
          Workflows
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">
          Spreadsheets of {name}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {workflows
            ? `What these runs worked with is deleted on ${monthDeletedFrom(month)}.`
            : "What the runs of this month worked with is not there any more."}
        </p>
      </header>
      {workflows && (
        <Section title="Workflows">
          <div className="space-y-2.5 px-5 pb-5">
            {workflows.length === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No runs in this month.
              </p>
            )}
            {workflows.map(({ workflowId, name: workflow, runs }) => (
              <DownloadRow
                key={workflowId}
                workflowId={workflowId}
                month={month}
                label={`Download ${workflow}, ${name}`}
              >
                {workflow}
                <span className="ml-2 whitespace-nowrap font-normal text-muted-foreground">
                  {runs === 1 ? "1 run" : `${inFull(runs)} runs`}
                </span>
              </DownloadRow>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
