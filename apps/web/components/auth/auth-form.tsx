"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { CONFIRMED } from "../../auth/pages";
import type { Provider } from "../../auth/providers";
import { authRequest } from "../../auth/request";
import { SHORTEST_PASSWORD } from "../../auth/shortest-password";
import { toast } from "../toast";
import { Button } from "../ui/button";
import { AuthCard, Field, isEmail } from "./auth-card";
import { CheckInbox } from "./check-inbox";
import { SocialSignIn } from "./social-sign-in";

type Problems = Partial<Record<"email" | "password" | "confirm", string>>;

const texts = {
  login: {
    title: "Welcome back",
    description: "Login to continue",
    button: "Login",
    question: "Don't have an account?",
    other: { href: "/signup", label: "Sign up" },
  },
  signup: {
    title: "Get Started",
    description: "Create your account to get started",
    button: "Sign up",
    question: "Already have an account?",
    other: { href: "/login", label: "Login" },
  },
};

/** The login page and the sign-up page, which differ in one field. */
export function AuthForm({
  kind,
  providers,
  areEmailsShown,
}: {
  kind: keyof typeof texts;
  providers: Provider[];
  /** In the terminal of the worker, instead of being sent. */
  areEmailsShown: boolean;
}) {
  const [problems, setProblems] = useState<Problems>({});
  const [isPending, setIsPending] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<string>();
  const isSignUp = kind === "signup";
  const text = texts[kind];

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    const found: Problems = {};
    if (!isEmail(email)) {
      found.email = "Please enter a valid email address";
    }
    if (!password) {
      found.password = "Password is required";
    } else if (isSignUp && password.length < SHORTEST_PASSWORD) {
      found.password = `Use at least ${SHORTEST_PASSWORD} characters`;
    }
    if (isSignUp && password !== form.get("confirm")) {
      found.confirm = "Passwords don't match";
    }
    setProblems(found);
    if (Object.keys(found).length > 0) return;

    setIsPending(true);
    const { problem, code } = isSignUp
      ? await authRequest("/sign-up/email", {
          name: email,
          email,
          password,
          callbackURL: CONFIRMED,
        })
      : await authRequest("/sign-in/email", {
          email,
          password,
          callbackURL: CONFIRMED,
        });
    // Signing in with the right password sends a new link as well.
    if (code === "EMAIL_NOT_VERIFIED" || (isSignUp && !problem)) {
      setIsPending(false);
      setUnconfirmed(email);
      return;
    }
    if (!problem) {
      // A full load, so that nothing from before the sign-in is kept.
      window.location.assign("/workflows");
      return;
    }
    toast.error(problem);
    setIsPending(false);
  };

  if (unconfirmed) {
    return (
      <CheckInbox
        email={unconfirmed}
        areEmailsShown={areEmailsShown}
        onBack={() => setUnconfirmed(undefined)}
      />
    );
  }
  return (
    <AuthCard title={text.title} description={text.description}>
      {/* Before the page is ready, a GET would put the password in the address. */}
      <form method="post" onSubmit={submit} noValidate>
        <div className="grid gap-6">
          <SocialSignIn providers={providers} disabled={isPending} />
          <div className="grid gap-5">
            <Field
              label="Email"
              name="email"
              type="email"
              placeholder="m@example.com"
              autoComplete="email"
              problem={problems.email}
            />
            <Field
              label="Password"
              name="password"
              type="password"
              placeholder="*********"
              autoComplete={isSignUp ? "new-password" : "current-password"}
              problem={problems.password}
            />
            {!isSignUp && (
              <Link
                href="/forgot-password"
                className="-mt-2 justify-self-end text-sm underline-offset-4 hover:underline"
              >
                Forgot password?
              </Link>
            )}
            {isSignUp && (
              <Field
                label="Confirm Password"
                name="confirm"
                type="password"
                placeholder="*********"
                autoComplete="new-password"
                problem={problems.confirm}
              />
            )}
            <Button
              type="submit"
              className="h-10 w-full rounded-xl text-sm font-semibold"
              disabled={isPending}
            >
              {text.button}
            </Button>
          </div>
          <div className="text-center text-sm">
            {text.question}{" "}
            <Link
              href={text.other.href}
              className="underline underline-offset-4"
            >
              {text.other.label}
            </Link>
          </div>
        </div>
      </form>
    </AuthCard>
  );
}
