"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { authRequest } from "../auth/request";
import { SHORTEST_PASSWORD } from "../auth/shortest-password";
import { Field } from "../components/auth/auth-card";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [problems, setProblems] = useState<{
    current?: string;
    password?: string;
    confirm?: string;
  }>({});

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const currentPassword = String(form.get("current"));
    const newPassword = String(form.get("password"));
    if (!currentPassword) {
      setProblems({ current: "Password is required" });
      return;
    }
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
    const { problem, code } = await authRequest("/change-password", {
      currentPassword,
      newPassword,
      // Whoever knew the old password is signed out.
      revokeOtherSessions: true,
    });
    setIsPending(false);
    if (code === "INVALID_PASSWORD") {
      setProblems({ current: "This is not your current password" });
    } else if (problem) toast.error(problem);
    else {
      onClose();
      router.refresh();
      toast.success("Password changed — other devices have been signed out");
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>
            You&apos;ll stay signed in here. Every other device will be signed
            out.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <Field
            label="Current password"
            name="current"
            type="password"
            autoComplete="current-password"
            disabled={isPending}
            problem={problems.current}
          />
          <Field
            label="New password"
            name="password"
            type="password"
            autoComplete="new-password"
            disabled={isPending}
            problem={problems.password}
          />
          <Field
            label="Confirm new password"
            name="confirm"
            type="password"
            autoComplete="new-password"
            disabled={isPending}
            problem={problems.confirm}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={isPending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Changing…" : "Change password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
