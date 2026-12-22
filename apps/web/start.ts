import { existsSync } from "node:fs";
import { join } from "node:path";
import { problemsWithSettings } from "./settings";

/** Refuses to start in production with settings that are missing or public. */
export function prepareSettings() {
  if (process.env.NODE_ENV !== "production") {
    // Next.js reads only `apps/web/.env`, and ours is in the root.
    const file = join(process.cwd(), "../../.env");
    if (existsSync(file)) process.loadEnvFile(file);
    return;
  }
  const problems = problemsWithSettings(process.env);
  if (problems.length === 0) return;
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
