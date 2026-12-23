"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { RESET_PASSWORD } from "../../auth/pages";
import { authRequest } from "../../auth/request";
import { toast } from "../toast";
import { Button } from "../ui/button";
import { AuthCard, Field, isEmail, LinkInTerminal } from "./auth-card";

export function ForgotPasswordForm({
  areEmailsShown,
}: {
  /** In the terminal of the worker, instead of being sent. */
  areEmailsShown: boolean;
}) {
  const [problem, setProblem] = useState<string>();
  const [isPending, setIsPending] = useState(false);
  const [isSent, setIsSent] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email")).trim();
    if (!isEmail(email)) {
      setProblem("Please enter a valid email address");
      return;
    }
    setProblem(undefined);
    setIsPending(true);
    const answer = await authRequest("/request-password-reset", {
      email,
      redirectTo: RESET_PASSWORD,
    });
    setIsPending(false);
    if (answer.problem) toast.error(answer.problem);
    else setIsSent(true);
  };

  return (
    <AuthCard
      title="Forgot password"
      description={
        isSent
          ? "Check your inbox for the reset link"
          : "Enter your email and we'll send you a reset link"
      }
    >
      {isSent ? (
        <div className="grid gap-6 text-center text-sm text-muted-foreground">
          <p>
            If an account exists for that email, a password reset link is on its
            way. The link expires in 1 hour.
          </p>
          {areEmailsShown && <LinkInTerminal />}
          <Button asChild variant="outline" className="h-10 w-full rounded-xl">
            <Link href="/login">Back to login</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <div className="grid gap-6">
            <Field
              label="Email"
              name="email"
              type="email"
              placeholder="m@example.com"
              autoComplete="email"
              problem={problem}
            />
            <Button
              type="submit"
              className="h-10 w-full rounded-xl text-sm font-semibold"
              disabled={isPending}
            >
              Send reset link
            </Button>
            <div className="text-center text-sm">
              Remembered it?{" "}
              <Link href="/login" className="underline underline-offset-4">
                Back to login
              </Link>
            </div>
          </div>
        </form>
      )}
    </AuthCard>
  );
}
