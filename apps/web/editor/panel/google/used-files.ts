import type { WorkflowStep } from "@z8x/core/contracts";
import type { NodeDescription } from "@z8x/core/node-format";
import { seenIn, tableSettingsOf } from "../sheet/table-settings";
import type { GoogleFile } from "./picker";
import { formSettingsOf, seenFormIn } from "./seen-form";

/** A file at Google that a step of the workflow uses. */
export interface UsedFile {
  id: string;
  name: string;
  /** The connection of the account that chose it. */
  connectionId: string;
  /** The names of the steps that use it. */
  steps: string[];
}

type Used = Omit<UsedFile, "steps">;

const readers: Record<
  GoogleFile,
  (step: WorkflowStep, node: NodeDescription) => Used | null
> = {
  spreadsheet({ settings }, { input }) {
    const names = tableSettingsOf(input);
    const seen = names && seenIn(settings[names.seen]);
    return seen && used(settings[names.file], seen.spreadsheet, seen);
  },
  form({ settings }, { input }) {
    const names = formSettingsOf(input);
    const seen = names && seenFormIn(settings[names.seen]);
    return seen && used(settings[names.file], seen.form, seen);
  },
};

const used = (
  id: unknown,
  name: string,
  { connectionId }: { connectionId: string },
): Used | null =>
  typeof id === "string" && id !== ""
    ? { id, name: name || id, connectionId }
    : null;

/**
 * The files that the steps of a workflow use. One that two accounts chose is there
 * twice, because Google opens a file only for an account that has chosen it.
 */
export function usedFiles(
  kind: GoogleFile,
  steps: WorkflowStep[],
  nodeOf: (step: WorkflowStep) => NodeDescription | undefined,
): UsedFile[] {
  const files = new Map<string, UsedFile>();
  for (const step of steps) {
    const node = nodeOf(step);
    const found = node && readers[kind](step, node);
    if (!found) continue;
    const key = JSON.stringify([found.id, found.connectionId]);
    const known = files.get(key);
    if (known) known.steps.push(step.name);
    else files.set(key, { ...found, steps: [step.name] });
  }
  return [...files.values()];
}

/** What a step can choose without Google's window. */
export interface FilesToChoose {
  /** Its own account has chosen these, so it can open them. */
  own: UsedFile[];
  /** Only another account of the workspace has chosen these. */
  others: (Used & { account: string })[];
}

export function filesToChoose(
  files: UsedFile[],
  /** The file of this step, which may not be saved yet. Its id is empty without one. */
  chosen: Used,
  connectionId: string,
  accounts: { id: string; name: string; accountName: string | null }[],
): FilesToChoose {
  const own = files.filter((file) => file.connectionId === connectionId);
  const isOwn = ({ id }: Used) => own.some((file) => file.id === id);
  const others = files.flatMap((file) => {
    const account = accounts.find(({ id }) => id === file.connectionId);
    // The panel already says it when another account chose the file of this step.
    return account && !isOwn(file) && file.id !== chosen.id
      ? [{ ...file, account: account.accountName || account.name }]
      : [];
  });
  // With nothing but what is chosen already, a list would only be in the way.
  if (own.every(({ id }) => id === chosen.id) && others.length === 0) {
    return { own: [], others };
  }
  const isUnsaved =
    chosen.id !== "" && chosen.connectionId === connectionId && !isOwn(chosen);
  return { own: isUnsaved ? [{ ...chosen, steps: [] }, ...own] : own, others };
}
