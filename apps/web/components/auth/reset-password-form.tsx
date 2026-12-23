"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { PASSWORD_CHANGED } from "../../auth/pages";
import { authRequest } from "../../auth/request";
import { SHORTEST_PASSWORD } from "../../auth/shortest-password";
import { toast } from "../toast";
import { Button } from "../ui/button";
import { AuthCard, Field } from "./auth-card";

/** @param token null when the link was wrong or too old. */
export function ResetPasswordForm({ token }: { token: string | null }) {
  const [problems, setProblems] = useState<{
    password?: string;
    confirm?: string;
  }>({});
  const [isPending, setIsPending] = useState(false);
  const [isRefused, setIsRefused] = useState(false);

  if (!token || isRefused) {
    return (
      <AuthCard
        title="Reset password"
        description="This reset link is invalid or has expired"
      >
        <div className="grid gap-6 text-center text-sm text-muted-foreground">
          <p>Request a new reset link to continue.</p>
          <Button asChild variant="outline" className="h-10 w-full rounded-xl">
            <Link href="/forgot-password">Request new link</Link>
          </Button>
        </div>
      </AuthCard>
    );
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const newPassword = String(form.get("password"));
    if (newPassword.length < SHORTEST_PASSWORD) {
      setProblems({ password: `Use at least ${SHORTEST_PASSWORD} characters` });
      return;
    }
    if (newPassword !== form.get("confirm")) {
      setProblems({ confirm: "Passwords don't match" });
      return;
    }
    setProblems({});
    setIsPending(true);
    const { problem, code } = await authRequest("/reset-password", {
      newPassword,
      token,
    });
    if (!problem) {
      // A full load, because every session of this person has ended.
      window.location.assign(PASSWORD_CHANGED);
      return;
    }
    setIsPending(false);
    if (code === "INVALID_TOKEN") setIsRefused(true);
    else toast.error(problem);
  };

  return (
    <AuthCard title="Reset password" description="Choose a new password">
      {/* Before the page is ready, a GET would put the password in the address. */}
      <form method="post" onSubmit={submit} noValidate>
        <div className="grid gap-6">
          <Field
            label="New password"
            name="password"
            type="password"
            placeholder="*********"
            autoComplete="new-password"
            problem={problems.password}
          />
          <Field
            label="Confirm password"
            name="confirm"
            type="password"
            placeholder="*********"
            autoComplete="new-password"
            problem={problems.confirm}
          />
          <Button
            type="submit"
            className="h-10 w-full rounded-xl text-sm font-semibold"
            disabled={isPending}
          >
            Reset password
          </Button>
        </div>
      </form>
    </AuthCard>
  );
}
