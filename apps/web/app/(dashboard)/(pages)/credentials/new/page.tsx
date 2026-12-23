import { requireWorkspace } from "../../../../../auth/workspace";
import { NewCredentialForm } from "../../../../../credentials/credential-form";
import { iconsOf } from "../../../../../credentials/icons";
import { shownLogins } from "../../../../../credentials/shown-logins";
import { loginTools } from "../../../../../credentials/tools";

export default async function Page() {
  await requireWorkspace();
  const logins = shownLogins(loginTools()).filter(({ kind }) => kind === "key");
  return (
    <div className="mx-auto flex w-full max-w-screen-md flex-col md:py-6">
      <NewCredentialForm logins={logins} icons={iconsOf(logins)} />
    </div>
  );
}
