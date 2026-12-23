import { readLogin } from "@z8x/adapters/postgres";
import { notFound } from "next/navigation";
import { requireWorkspace } from "../../../../../auth/workspace";
import { EditCredentialForm } from "../../../../../credentials/credential-form";
import { shownLogins } from "../../../../../credentials/shown-logins";
import { loginTools } from "../../../../../credentials/tools";
import { database } from "../../../../../database";

export default async function Page({
  params,
}: PageProps<"/credentials/[credentialId]">) {
  const { workspace } = await requireWorkspace();
  const { credentialId } = await params;
  const saved = await readLogin(database(), {
    workspaceId: workspace.id,
    connectionId: credentialId,
  });
  if (!saved) notFound();
  const { id, app, name, accountName } = saved;
  const login = shownLogins(loginTools()).find((login) => login.app === app);
  return (
    <div className="mx-auto flex w-full max-w-screen-md flex-col md:py-6">
      <EditCredentialForm
        credential={{ id, name, accountName }}
        login={login ?? null}
      />
    </div>
  );
}
