/** A secret as `connections` stores it. */
export interface SealedSecret {
  encryptedData: Uint8Array<ArrayBuffer>;
  /** The secret's own key, locked by the master key. */
  lockedKey: Uint8Array<ArrayBuffer>;
  masterKeyVersion: string;
}

/**
 * Encrypts saved sign-ins. A secret sealed for one workspace cannot be opened
 * for another. Only the worker may call `open`.
 */
export interface KeyVault {
  seal(workspaceId: string, secret: string): Promise<SealedSecret>;
  open(workspaceId: string, sealed: SealedSecret): Promise<string>;
}
