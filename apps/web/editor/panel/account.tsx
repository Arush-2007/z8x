import type { NodeDescription } from "@z8x/core/node-format";

/**
 * The account that a step uses. While a node needs one and none is chosen, the
 * panel shows only this.
 */
export function Account({
  connectionId,
}: {
  /** The app, and what this node may do in it. */
  connection: NonNullable<NodeDescription["connection"]>;
  connectionId: string | null;
  onChange: (connectionId: string | null) => void;
}) {
  if (connectionId !== null) return null;
  return (
    <p className="py-6 text-center text-muted-foreground text-sm">
      This step needs an account
    </p>
  );
}
