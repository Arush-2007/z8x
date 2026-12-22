import { readSamples } from "@z8x/adapters/postgres";
import type { NextRequest } from "next/server";
import { requireWorkspace } from "../../../../../auth/workspace";
import { database } from "../../../../../database";
import {
  fieldsIn,
  type GivenByStep,
} from "../../../../../editor/panel/picker/given-fields";

/** What the earlier steps gave in the latest runs, for the variable picker. */
export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/api/workflows/[workflowId]/samples">,
): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const { workflowId } = await params;
  const samples = await readSamples(
    database(),
    { workspaceId: workspace.id, workflowId },
    request.nextUrl.searchParams.getAll("step"),
  );
  if (!samples) {
    return Response.json(
      { problem: "This workflow was not found." },
      { status: 404 },
    );
  }
  const given: Record<string, GivenByStep> = {};
  for (const [stepId, { items, isTooLarge }] of samples) {
    given[stepId] = { fields: fieldsIn(items), isTooLarge };
  }
  return Response.json({ given });
}
