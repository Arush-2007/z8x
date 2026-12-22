"use client";

import { LogOutIcon, UserRoundIcon } from "lucide-react";
import Link from "next/link";
import { authRequest } from "../auth/request";
import { toast } from "./toast";
import { AnchoredMenu } from "./ui/anchored-menu";
import { DropdownMenuItem, DropdownMenuSeparator } from "./ui/dropdown-menu";
import type { MenuProps } from "./use-menu";

async function signOut() {
  const { problem } = await authRequest("/sign-out");
  // A full load, so that nothing of this person stays in the browser.
  if (problem === undefined) window.location.assign("/login");
  else toast.error(problem);
}

export function UserMenu(props: MenuProps) {
  return (
    <AnchoredMenu
      {...props}
      label="Your account"
      align="end"
      side="top"
      className="w-52"
    >
      <DropdownMenuItem asChild>
        <Link href="/profile">
          <UserRoundIcon className="size-4" />
          Profile
        </Link>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={signOut}>
        <LogOutIcon className="size-4" />
        Sign out
      </DropdownMenuItem>
    </AnchoredMenu>
  );
}
