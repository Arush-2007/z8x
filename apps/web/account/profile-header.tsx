"use client";

import { BadgeCheckIcon, CheckIcon, PencilIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { authRequest } from "../auth/request";
import { toast } from "../components/toast";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { UserAvatar } from "../components/user-avatar";
import { LONGEST_NAME } from "./names";
import { CARD } from "./section-card";

export interface Person {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

export function ProfileHeader({
  person,
  isConfirmed,
  memberSince,
}: {
  person: Person;
  isConfirmed: boolean;
  /** Such as “22 December 2026”. */
  memberSince: string;
}) {
  return (
    <Card className={CARD}>
      <CardContent className="flex flex-col gap-6 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-5 sm:flex-row sm:items-center">
          <UserAvatar
            {...person}
            className="size-20 text-xl ring-2 ring-primary/15"
          />
          <div className="min-w-0 space-y-1">
            <Name name={person.name} />
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm text-muted-foreground">
                {person.email}
              </p>
              {isConfirmed ? (
                <Badge
                  variant="secondary"
                  className="gap-1 text-emerald-600 dark:text-emerald-400"
                >
                  <BadgeCheckIcon className="size-3.5" />
                  Verified
                </Badge>
              ) : (
                <Badge variant="outline" className="text-muted-foreground">
                  Unverified
                </Badge>
              )}
            </div>
          </div>
        </div>
        <div className="shrink-0 text-sm text-muted-foreground sm:text-right">
          <p className="text-xs uppercase tracking-wide">Member since</p>
          <p className="font-medium text-foreground">{memberSince}</p>
        </div>
      </CardContent>
    </Card>
  );
}

/** The name, and the field to change it in the same place. */
function Name({ name: saved }: { name: string }) {
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(false);
  const [isPending, setIsPending] = useState(false);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name")).trim();
    if (!name) {
      toast.error("Your name can't be empty");
      return;
    }
    if (name !== saved) {
      setIsPending(true);
      const { problem } = await authRequest("/update-user", { name });
      setIsPending(false);
      if (problem) {
        toast.error(problem);
        return;
      }
      // The side bar shows the name too.
      router.refresh();
      toast.success("Name updated");
    }
    setIsEditing(false);
  };

  if (!isEditing) {
    return (
      <div className="flex items-center gap-1.5">
        <h1 className="truncate text-xl font-semibold tracking-tight">
          {saved}
        </h1>
        <Button
          size="icon"
          variant="ghost"
          className="size-7 text-muted-foreground"
          aria-label="Edit name"
          onClick={() => setIsEditing(true)}
        >
          <PencilIcon className="size-3.5" />
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={save} className="flex items-center gap-2">
      <Input
        autoFocus
        name="name"
        defaultValue={saved}
        maxLength={LONGEST_NAME}
        disabled={isPending}
        className="h-9 max-w-64"
        aria-label="Your name"
        onKeyDown={(event) => {
          if (event.key === "Escape") setIsEditing(false);
        }}
      />
      <Button
        type="submit"
        size="icon"
        variant="ghost"
        className="size-8"
        disabled={isPending}
        aria-label="Save name"
      >
        <CheckIcon className="size-4" />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-8"
        disabled={isPending}
        aria-label="Cancel"
        onClick={() => setIsEditing(false)}
      >
        <XIcon className="size-4" />
      </Button>
    </form>
  );
}
