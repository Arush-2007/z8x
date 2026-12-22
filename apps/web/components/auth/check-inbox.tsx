"use client";

import { useState } from "react";
import { CONFIRMED } from "../../auth/pages";
import { authRequest } from "../../auth/request";
import { toast } from "../toast";
import { Button } from "../ui/button";
import { AuthCard, LinkInTerminal } from "./auth-card";

/** After signing up, until the person has opened the link in their email. */
export function CheckInbox({
  email,
  areEmailsShown,
  onBack,
}: {
  email: string;
  areEmailsShown: boolean;
  onBack: () => void;
}) {
  const [isPending, setIsPending] = useState(false);
  const sendAgain = async () => {
    setIsPending(true);
    const { problem } = await authRequest("/send-verification-email", {
      email,
      callbackURL: CONFIRMED,
    });
    setIsPending(false);
    if (problem) toast.error(problem);
    else toast.success("We sent it again");
  };
  return (
    <AuthCard
      title="Confirm your email"
      description="Check your inbox for the link"
    >
      <div className="grid gap-6 text-center text-sm text-muted-foreground">
        <p className="break-words">
          We sent a link to {email}. Open it, and then log in. The link expires
          in 1 hour.
        </p>
        {areEmailsShown && <LinkInTerminal />}
        <Button
          variant="outline"
          className="h-10 w-full rounded-xl"
          disabled={isPending}
          onClick={sendAgain}
        >
          Send it again
        </Button>
        <button
          type="button"
          className="underline underline-offset-4"
          onClick={onBack}
        >
          Use another address
        </button>
      </div>
    </AuthCard>
  );
}
