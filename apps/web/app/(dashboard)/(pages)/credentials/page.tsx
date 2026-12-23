import { listLogins } from "@z8x/adapters/postgres";
import { formatDistanceToNow } from "date-fns";
import { requireWorkspace } from "../../../../auth/workspace";
import { CredentialsPage } from "../../../../credentials/credentials-page";
import { iconsOf } from "../../../../credentials/icons";
import { textOfMissing } from "../../../../credentials/login-answers";
import { shownLogins } from "../../../../credentials/shown-logins";
import { loginTools } from "../../../../credentials/tools";
import { database } from "../../../../database";

export default async function Page({
  searchParams,
}: PageProps<"/credentials">) {
  const { workspace } = await requireWorkspace();
  const { login, connection, missing } = await searchParams;
  const saved = await listLogins(database(), { workspaceId: workspace.id });
  const logins = shownLogins(loginTools());
  return (
    <CredentialsPage
      logins={logins}
      icons={iconsOf(logins)}
      answer={{
        login: typeof login === "string" ? login : null,
        isConnected: connection !== undefined,
        missing: textOfMissing(
          typeof missing === "string" ? missing : null,
          Object.assign({}, ...logins.map(({ scopeNames }) => scopeNames)),
        ),
      }}
      credentials={saved.map(
        ({ id, app, name, accountName, createdAt, updatedAt, refusedAt }) => ({
          id,
          app,
          name,
          accountName,
          created: ago(createdAt),
          updated: ago(updatedAt),
          refused: refusedAt && ago(refusedAt),
        }),
      )}
    />
  );
}

/** Written here, so that the browser needs no code for it. */
const ago = (date: Date) => formatDistanceToNow(date, { addSuffix: true });
