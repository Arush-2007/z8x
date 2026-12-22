"use client";

import { useEffect } from "react";
import { toast } from "../toast";

/** Better Auth's codes. Its own text is not shown, as anyone can write a link. */
const messages: Record<string, string> = {
  SIGN_UP_NOT_ALLOWED:
    "This email address is not invited yet. Ask us to add it, then sign in again.",
  account_not_linked:
    "You already have an account with this email address. Login with your password instead.",
  access_denied: "You cancelled the sign-in.",
};

/** Shows why signing in with Google or GitHub sent the person back here. */
export function SignInProblem({ code }: { code: string }) {
  useEffect(() => {
    toast.error(messages[code] ?? "Sign-in failed. Please try again.", {
      id: "sign-in",
      duration: 10_000,
    });
  }, [code]);
  return null;
}
