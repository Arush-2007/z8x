import type { TriggerStore } from "@z8x/core/contracts";
import type { Database } from "../client";
import { checkQueries } from "./checks";
import { scheduleQueries } from "./schedules";
import { upkeepQueries } from "./upkeep";
import { webhookQueries } from "./webhooks";

export { saveTriggers } from "./publish";

export function triggerStore(database: Database): TriggerStore {
  return {
    ...webhookQueries(database),
    ...scheduleQueries(database),
    ...checkQueries(database),
    ...upkeepQueries(database),
  };
}
