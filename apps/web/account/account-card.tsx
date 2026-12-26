"use client";

import { AtSignIcon, KeyRoundIcon, UserRoundIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { RESET_PASSWORD } from "../auth/pages";
import { authRequest } from "../auth/request";
import { later } from "../components/later";
import { LongText } from "../components/long-text";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import { CopyButton } from "../editor/panel/copy-button";
import { SectionCard } from "./section-card";

const ChangeEmailDialog = later(() =>
  import("./change-email-dialog").then((file) => file.ChangeEmailDialog),
);
const ChangePasswordDialog = later(() =>
  import("./change-password-dialog").then((file) => file.ChangePasswordDialog),
);

export function AccountCard({
  id,
  email,
  hasPassword,
}: {
  id: string;
  email: string;
  hasPassword: boolean;
}) {
  const [opened, setOpened] = useState<"email" | "password" | null>(null);
  const [isSending, setIsSending] = useState(false);
  const close = () => setOpened(null);

  // Whoever sits at a computer that was left signed in cannot open this email.
  const sendPasswordLink = async () => {
    setIsSending(true);
    const { problem } = await authRequest("/request-password-reset", {
      email,
      redirectTo: RESET_PASSWORD,
    });
    setIsSending(false);
    if (problem) toast.error(problem);
    else toast.success(`Check ${email} for a link to set your password`);
  };

  return (
    <SectionCard
      icon={UserRoundIcon}
      title="Account"
      description="How you sign in, and the identifier support will ask for."
      className="divide-y"
    >
      <Row
        label="Email address"
        description={
          <span className="flex items-center gap-1.5">
            <AtSignIcon className="size-3.5 shrink-0" />
            <LongText label="Email address">{email}</LongText>
          </span>
        }
      >
        <Button
          variant="outline"
          size="sm"
          aria-label="Change email address"
          onPointerEnter={ChangeEmailDialog.preload}
          onClick={() => setOpened("email")}
        >
          Change
        </Button>
      </Row>
      <Row
        label="Password"
        description={
          hasPassword
            ? "Changing it signs out every other device."
            : "You sign in with a connected account. Add a password as a backup."
        }
      >
        {hasPassword ? (
          <Button
            variant="outline"
            size="sm"
            aria-label="Change password"
            onPointerEnter={ChangePasswordDialog.preload}
            onClick={() => setOpened("password")}
          >
            <KeyRoundIcon className="size-4" />
            Change
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={isSending}
            onClick={sendPasswordLink}
          >
            <KeyRoundIcon className="size-4" />
            {isSending ? "Sending…" : "Set a password"}
          </Button>
        )}
      </Row>
      <Row
        label="User ID"
        description="Quote this when you contact support — it identifies your account without exposing anything personal."
      >
        <code className="max-w-[14rem] rounded-lg bg-muted px-2.5 py-1.5 font-mono text-xs">
          <LongText label="User ID">{id}</LongText>
        </code>
        <CopyButton
          value={id}
          label="Copy user ID"
          copied="User ID copied"
          size="icon"
          variant="ghost"
        />
      </Row>
      {opened === "email" && (
        <ChangeEmailDialog email={email} onClose={close} onFailed={close} />
      )}
      {opened === "password" && (
        <ChangePasswordDialog onClose={close} onFailed={close} />
      )}
    </SectionCard>
  );
}

function Row({
  label,
  description,
  children,
}: {
  label: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium">{label}</p>
        <div className="text-sm text-muted-foreground">{description}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}
