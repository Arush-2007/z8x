"use client";

import Link from "next/link";
import { type FormEvent, useId, useState } from "react";
import type { Provider } from "../../auth/providers";
import { authRequest } from "../../auth/request";
import { SHORTEST_PASSWORD } from "../../auth/shortest-password";
import { toast } from "../toast";
import { Button } from "../ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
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
}: {
  kind: keyof typeof texts;
  providers: Provider[];
}) {
  const [problems, setProblems] = useState<Problems>({});
  const [isPending, setIsPending] = useState(false);
  const isSignUp = kind === "signup";
  const text = texts[kind];

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    const found: Problems = {};
    if (!/^\S+@\S+\.\S+$/.test(email)) {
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
    const { problem } = isSignUp
      ? await authRequest("/sign-up/email", { name: email, email, password })
      : await authRequest("/sign-in/email", { email, password });
    if (!problem) {
      // A full load, so that nothing from before the sign-in is kept.
      window.location.assign("/workflows");
      return;
    }
    toast.error(problem);
    setIsPending(false);
  };

  return (
    <Card className="border-border/70 bg-card/90 shadow-lg backdrop-blur">
      <CardHeader className="text-center">
        <CardTitle className="text-2xl tracking-tight">{text.title}</CardTitle>
        <CardDescription className="text-sm">
          {text.description}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate>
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
      </CardContent>
    </Card>
  );
}

function Field({
  label,
  problem,
  ...input
}: React.ComponentProps<typeof Input> & { label: string; problem?: string }) {
  const id = useId();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <Label
        htmlFor={id}
        data-error={problem !== undefined}
        className="data-[error=true]:text-destructive"
      >
        {label}
      </Label>
      <Input
        id={id}
        aria-invalid={problem !== undefined}
        aria-describedby={problem && `${id}-problem`}
        {...input}
      />
      {problem && (
        <p id={`${id}-problem`} className="text-destructive text-sm">
          {problem}
        </p>
      )}
    </div>
  );
}
