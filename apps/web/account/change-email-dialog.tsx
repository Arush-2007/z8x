"use client";

import { type FormEvent, useState } from "react";
import { authRequest } from "../auth/request";
import { isEmail } from "../components/auth/auth-card";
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
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";

/** Nothing changes until both addresses have opened their link. */
export function ChangeEmailDialog({
  email,
  onClose,
}: {
  email: string;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [isPending, setIsPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const newEmail = typed.trim().toLowerCase();
    if (!isEmail(newEmail)) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (newEmail === email.toLowerCase()) {
      toast.error("That's already your email address.");
      return;
    }
    setIsPending(true);
    const { problem } = await authRequest("/change-email", {
      newEmail,
      callbackURL: `/profile?${new URLSearchParams({ newEmail })}`,
    });
    setIsPending(false);
    if (problem) {
      toast.error(problem);
      return;
    }
    onClose();
    toast.success(`Confirmation link sent to ${email}`);
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change email address</DialogTitle>
          <DialogDescription>
            We&apos;ll email a confirmation link to {email}, and then one to the
            new address. Your address changes only after you click both.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <div className="space-y-2">
            <Label htmlFor="new-email">New email address</Label>
            <Input
              id="new-email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              value={typed}
              disabled={isPending}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={isPending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending || !typed.trim()}>
              {isPending ? "Sending…" : "Send confirmation"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
