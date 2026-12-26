import { notFound } from "next/navigation";
import { requireWorkspace } from "../../../../../auth/workspace";
import { NodeIcon } from "../../../../../runs/node-icon";
import { wayBack } from "../../../../../runs/run-address";
import { RunPage } from "../../../../../runs/run-page";
import { readRunView } from "../../../../../runs/run-view";

export default async function Page({
  params,
  searchParams,
}: PageProps<"/executions/[runId]">) {
  const { workspace } = await requireWorkspace();
  const { runId } = await params;
  const read = await readRunView({ workspaceId: workspace.id, runId });
  if (!read) notFound();
  const { from } = await searchParams;
  return (
    <div className="mx-auto w-full max-w-6xl">
      <RunPage
        // Another run starts with nothing open.
        key={runId}
        first={read.view}
        back={wayBack(from)}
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
