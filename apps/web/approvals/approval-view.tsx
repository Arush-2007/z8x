import type { Approval } from "@z8x/adapters/postgres";
import { formatDistanceToNow, formatDistanceToNowStrict } from "date-fns";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { TestBadge } from "../runs/test-badge";
import { ApprovalForm } from "./approval-form";

export function ApprovalView({ approval }: { approval: Approval }) {
  const { state, question, workflowName } = approval;
  return (
    <Card className="rounded-md shadow-none">
      <CardHeader>
        <CardTitle className="flex min-w-0 items-center gap-2">
          <h1 className="min-w-0 break-words">{question.title}</h1>
          {approval.isTest && <TestBadge />}
        </CardTitle>
        <CardDescription>
          <Link
            href={`/executions/${approval.runId}`}
            className="text-primary hover:underline"
          >
            A run
          </Link>{" "}
          of {workflowName} asks this at the step {approval.stepName}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="rounded-md bg-muted p-4 text-sm">{noteOf(approval)}</p>
        {state === "open" ? (
          <ApprovalForm approvalId={approval.id} asked={question.texts} />
        ) : (
          <ul className="space-y-2">
            {question.texts.map(({ key, text, title }) => (
              <li
                key={key}
                className="whitespace-pre-wrap break-words rounded-md border p-3 text-sm"
              >
                {title && <p className="font-medium">{title}</p>}
                {text}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function noteOf({ state, question, expiresAt, answeredAt }: Approval): string {
  const when = answeredAt
    ? ` ${formatDistanceToNow(answeredAt, { addSuffix: true })}`
    : "";
  switch (state) {
    case "open":
      return `${
        question.texts.length === 1
          ? "Read it, change it if you like, and then approve or reject it."
          : `Read all ${question.texts.length} texts, and change them if you like. Your answer counts for all of them.`
      } If nobody answers in the next ${formatDistanceToNowStrict(expiresAt)}, the run goes on as if you had rejected it.`;
    case "approved":
      return `This was approved${when}, as you see it here.`;
    case "rejected":
      return `This was rejected${when}.`;
    case "expired":
      return "Nobody answered in time, so the run goes on as if this had been rejected.";
    case "stopped":
      return "The run was stopped before anybody answered.";
  }
}
