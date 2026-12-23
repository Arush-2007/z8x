/** Uploaded files, finished documents and step results too large for a row. */
export interface FileStore {
  save(
    workspaceId: string,
    key: string,
    file: { contentType: string; data: Uint8Array },
  ): Promise<void>;
  read(workspaceId: string, key: string): Promise<Uint8Array>;
  /** Does nothing if the file is already gone. */
  remove(workspaceId: string, key: string): Promise<void>;
  /**
   * Removes every file whose key begins with `<folder>/`. Does nothing if there
   * is none.
   */
  removeFolder(workspaceId: string, folder: string): Promise<void>;
}
