import { problemsNow } from "@z8x/core/triggers";
import { triggers } from "../../triggers";

/** Asked for now, never when the app is built. */
export const dynamic = "force-dynamic";

/** For the uptime check: 200 when all is well, otherwise 503 and what is wrong. */
export async function GET(): Promise<Response> {
  const problems = await problemsNow(triggers());
  return Response.json(
    { ok: problems.length === 0, problems },
    { status: problems.length === 0 ? 200 : 503 },
  );
}
