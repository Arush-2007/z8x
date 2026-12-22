import { notFound } from "next/navigation";
import { requireWorkspace } from "../../../../../auth/workspace";
import { NodeIcon } from "../../../../../runs/node-icon";
import { RunPage } from "../../../../../runs/run-page";
import { readRunView } from "../../../../../runs/run-view";

export default async function Page({
  params,
}: PageProps<"/executions/[runId]">) {
  const { workspace } = await requireWorkspace();
  const { runId } = await params;
  const read = await readRunView({ workspaceId: workspace.id, runId });
  if (!read) notFound();
  return (
    <div className="mx-auto w-full max-w-6xl">
      <RunPage
        // Another run starts with nothing open.
        key={runId}
        first={read.view}
        icons={Object.fromEntries(
          read.document.steps.map(({ id, type, version }) => [
            id,
            <NodeIcon key={id} type={type} version={version} />,
          ]),
        )}
      />
    </div>
  );
}
