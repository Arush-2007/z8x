import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import type { FileStore } from "@z8x/core/contracts";

/** Keeps files in a folder on this machine, one folder per workspace. */
export function localFileStore(folder: string): FileStore {
  const pathOf = (workspaceId: string, key: string) => {
    const own = resolve(folder, workspaceId);
    const path = resolve(own, key);
    if (dirname(own) !== resolve(folder) || !path.startsWith(own + sep)) {
      throw new Error("A file's key cannot lead out of its workspace");
    }
    return path;
  };
  return {
    async save(workspaceId, key, { data }) {
      const path = pathOf(workspaceId, key);
      await mkdir(dirname(path), { recursive: true });
      // Renaming takes one step, so nobody ever reads half a file.
      const unfinished = `${path}.${randomUUID()}`;
      await writeFile(unfinished, data);
      await rename(unfinished, path);
    },
    read: async (workspaceId, key) => readFile(pathOf(workspaceId, key)),
    remove: async (workspaceId, key) =>
      rm(pathOf(workspaceId, key), { force: true }),
    removeFolder: async (workspaceId, folder) =>
      rm(pathOf(workspaceId, folder), { force: true, recursive: true }),
  };
}
