"use client";

import { useEffect } from "react";
import { toast } from "../toast";

/** Better Auth's codes. Its own text is not shown, as anyone can write a link. */
const problems: Record<string, string> = {
  SIGN_UP_NOT_ALLOWED:
    "This email address is not invited yet. Ask us to add it, then sign in again.",
  account_not_linked:
    "You already have an account with this email address. Login the way you did before, or choose a password with “Forgot password?”.",
  ADDRESS_NOT_CHECKED:
    "This email address is not confirmed at Google or GitHub yet. Confirm it there, or sign up with a password.",
  access_denied: "You cancelled the sign-in.",
  email_not_verified: "Confirm your email address first. We sent you a link.",
  TOKEN_EXPIRED: "This link has expired. Login, and we send you a new one.",
  INVALID_TOKEN: "This link does not work any more. Login to get a new one.",
};

const messages: Record<string, string> = {
  confirmed: "Your email address is confirmed. Login to continue.",
  "password-changed": "Password reset. Please log in.",
};

/** Says why somebody was sent to the login page. */
export function SignInMessage({
  error,
  message,
}: {
  error?: string;
  message?: string;
}) {
  useEffect(() => {
    const options = { id: "sign-in", duration: 10_000 };
    if (error) {
      toast.error(
        problems[error] ?? "Sign-in failed. Please try again.",
        options,
      );
    } else if (message && messages[message]) {
      toast.success(messages[message], options);
    }
  }, [error, message]);
  return null;
}
