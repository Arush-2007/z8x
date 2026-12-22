import type { SealedSecret } from "./key-vault";

/** A saved sign-in to another app, opened for one node or check. */
export interface Connection {
  id: string;
  /** Such as `google` or `telegram`. */
  app: string;
  /** Such as an access token or a bot token. Never return or log these. */
  secrets: Record<string, string>;
}

/** The same sign-in as `connections` stores it. Open it with `KeyVault`. */
export interface SealedConnection {
  id: string;
  app: string;
  sealed: SealedSecret;
}

export interface ConnectionStore {
  /**
   * Reads these connections in one query, by id. One that is missing, or that
   * belongs to another workspace, is left out.
   */
  read(
    workspaceId: string,
    ids: string[],
  ): Promise<Map<string, SealedConnection>>;

  /**
   * Renews a sign-in that the app no longer accepts, saves it and returns it.
   * The adapter knows how each app does this, so `core` holds no Google code.
   *
   * Only one refresh runs at a time per connection. Others wait for it. If the
   * saved connection already differs from `refused`, someone else has renewed
   * it, and that one is returned. Throws `SignInExpiredError` when the customer
   * must sign in again.
   */
  refresh(
    workspaceId: string,
    refused: SealedConnection,
  ): Promise<SealedConnection>;
}
