import type { Adapters } from "../contracts/adapters";
import type {
  Connection,
  SealedConnection,
} from "../contracts/connection-store";
import type { AnyNode } from "../node-format/define-node";
import { PermanentError } from "../node-format/errors";

/** The sign-ins of one run: read together at the start, opened when first used. */
export class RunConnections {
  private sealed = new Map<string, SealedConnection>();
  private readonly opened = new Map<string, Connection>();

  constructor(
    private readonly adapters: Pick<Adapters, "connections" | "keys">,
    private readonly workspaceId: string,
  ) {}

  async read(ids: (string | null)[]): Promise<void> {
    const wanted = [...new Set(ids.filter((id) => id !== null))];
    if (wanted.length === 0) return;
    this.sealed = await this.adapters.connections.read(
      this.workspaceId,
      wanted,
    );
  }

  /** Null for a node that needs no connection. */
  async open(node: AnyNode, id: string | null): Promise<Connection | null> {
    if (!node.connection) return null;
    const already = id && this.opened.get(id);
    if (already) return already;

    const sealed = id ? this.sealed.get(id) : undefined;
    if (!sealed) {
      throw new PermanentError(
        `This step has no connection to ${node.connection.app}. Choose one and publish again.`,
      );
    }
    if (sealed.app !== node.connection.app) {
      throw new PermanentError(
        `This step needs a connection to ${node.connection.app}, not to ${sealed.app}`,
      );
    }
    const text = await this.adapters.keys.open(this.workspaceId, sealed.sealed);
    const connection = {
      id: sealed.id,
      app: sealed.app,
      secrets: secretsIn(text),
    };
    this.opened.set(sealed.id, connection);
    return connection;
  }

  /** Throws `SignInExpiredError` when the customer must sign in again. */
  async renew(id: string): Promise<void> {
    const refused = this.sealed.get(id);
    if (!refused) return;
    this.sealed.set(
      id,
      await this.adapters.connections.refresh(this.workspaceId, refused),
    );
    this.opened.delete(id);
  }
}

/** What `KeyVault.seal` was given: the secrets as JSON. */
function secretsIn(text: string): Record<string, string> {
  try {
    return JSON.parse(text);
  } catch {
    // The error of `JSON.parse` quotes the text, and this one holds secrets.
    throw new PermanentError("This connection is damaged. Connect it again.");
  }
}
