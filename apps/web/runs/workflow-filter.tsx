"use client";

import { useRouter } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { addressOf, type RunFilter } from "./run-address";

const ALL = "all";

export function WorkflowFilter({
  filter,
  workflows,
}: {
  filter: RunFilter;
  workflows: { id: string; name: string }[];
}) {
  const router = useRouter();
  return (
    <Select
      value={filter.workflowId ?? ALL}
      onValueChange={(chosen) =>
        router.push(
          addressOf({ ...filter, workflowId: chosen === ALL ? null : chosen }),
          { scroll: false },
        )
      }
    >
      <SelectTrigger
        size="sm"
        aria-label="Workflow"
        className="ml-auto min-w-[200px] max-w-md rounded-3xl border-border/80 bg-card shadow-none"
      >
        <SelectValue placeholder="All workflows" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All workflows</SelectItem>
        {workflows.map(({ id, name }) => (
          <SelectItem key={id} value={id}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
