/** A secret as `connections` stores it. */
export interface SealedSecret {
  encryptedData: Uint8Array<ArrayBuffer>;
  /** The secret's own key, locked by the master key. */
  lockedKey: Uint8Array<ArrayBuffer>;
  masterKeyVersion: string;
}

/** The half that the web app gets: it can save a sign-in, and never read one. */
export interface Sealer {
  seal(workspaceId: string, secret: string): Promise<SealedSecret>;
}

/**
 * Encrypts saved sign-ins. A secret sealed for one workspace cannot be opened
 * for another. Only the worker may call `open`.
 */
export interface KeyVault extends Sealer {
  open(workspaceId: string, sealed: SealedSecret): Promise<string>;
  /**
   * Gets the key for one new secret, before that secret exists. Sealing with it
   * cannot fail, which matters for a secret that is given only once.
   */
  newSeal(workspaceId: string): Promise<(secret: string) => SealedSecret>;
}
