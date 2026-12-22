import { readTimeZone } from "@z8x/adapters/postgres";
import { nextTime } from "@z8x/core/triggers";
import type { NextRequest } from "next/server";
import { requireWorkspace } from "../../../auth/workspace";
import { database } from "../../../database";

const HOW_MANY = 3;

/** The next times of a schedule, calculated by the code that starts it. */
export async function GET(request: NextRequest): Promise<Response> {
  const { workspace } = await requireWorkspace();
  const cron = request.nextUrl.searchParams.get("cron") ?? "";
  const timeZone =
    request.nextUrl.searchParams.get("timeZone") ||
    (await readTimeZone(database(), workspace.id));
  try {
    const times: Date[] = [];
    let last = new Date();
    while (times.length < HOW_MANY) {
      last = nextTime({ cron }, timeZone, last);
      times.push(last);
    }
    return Response.json({ timeZone, times });
  } catch {
    return Response.json(
      {
        problem:
          "That schedule isn’t valid. Check the cron expression and timezone.",
      },
      { status: 400 },
    );
  }
}
