"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useState } from "react";
import { toast } from "../components/toast";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { HelpLayer, showProblem } from "../editor/panel/help";
import { useChange } from "../lib/use-change";
import { renameCredentialAction } from "./actions";
import { Field, KeyFields, SaveButton } from "./key-fields";
import { loginAddress } from "./requests";
import type { ShownLogin } from "./shown-logins";
import { keyTypesOf, useKeyForm } from "./use-key-form";

/** Saves a new key. Apps that a person logs in at are on the list itself. */
export function NewCredentialForm({
  logins,
  icons,
}: {
  logins: ShownLogin[];
  /** By app. */
  icons: Record<string, ReactNode>;
}) {
  const router = useRouter();
  const form = useKeyForm(keyTypesOf(logins));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if ((await form.save()) === null) return;
    toast.success("Credential created");
    router.push("/credentials");
  };
  return (
    <FormCard
      title="Create Credential"
      description="Add a new API key or credential to your account"
      onSubmit={submit}
      isBusy={form.isSaving}
      problem={form.problem}
      button="Create"
    >
      <KeyFields form={form} withName iconOf={(app) => icons[app]} />
    </FormCard>
  );
}

/** Renames a login, and gives a key a new secret. The old one is never shown. */
export function EditCredentialForm({
  credential,
  login,
}: {
  credential: { id: string; name: string; accountName: string | null };
  login: ShownLogin | null;
}) {
  const router = useRouter();
  const { id, accountName } = credential;
  const [name, setName] = useState(credential.name);
  const [nameProblem, setNameProblem] = useState<string>();
  const [isReplacing, setIsReplacing] = useState(false);
  const form = useKeyForm(login ? keyTypesOf([login]) : [], id);
  const rename = useChange();
  const isKey = login?.kind === "key";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "") {
      setNameProblem("Name is required");
      // At a second try it is already there, so nothing new would open.
      showProblem(event.currentTarget.querySelector("[data-problem]"));
      return;
    }
    if (isReplacing && (await form.save()) === null) return;
    rename.run(
      () => renameCredentialAction(id, name),
      () => {
        toast.success("Credential updated");
        router.push("/credentials");
      },
    );
  };

  return (
    <FormCard
      title="Edit Credential"
      description="Update your API key or credential details"
      onSubmit={submit}
      isBusy={form.isSaving || rename.isPending}
      problem={form.problem}
      button="Update"
    >
      <Field
        title="Name"
        value={name}
        onChange={(text) => {
          setName(text);
          setNameProblem(undefined);
        }}
        problem={nameProblem}
      />
      {login ? (
        <p className="text-muted-foreground text-sm">
          {login.name}
          {accountName ? `, connected as ${accountName}` : ""}
        </p>
      ) : null}
      {isKey && isReplacing ? (
        <div className="space-y-6 rounded-xl border p-4">
          <KeyFields form={form} withName={false} />
        </div>
      ) : null}
      {isKey ? (
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              form.clear();
              setIsReplacing(!isReplacing);
            }}
          >
            {isReplacing ? "Keep the old key" : "Replace the key"}
          </Button>
          <p className="text-muted-foreground text-sm">
            Saved keys are never shown again. Every workflow that uses this one
            goes on with the new key.
          </p>
        </div>
      ) : null}
      {login?.kind === "app" && login.isAvailable ? (
        <Button variant="outline" size="sm" asChild>
          <a href={loginAddress(login.app)}>Connect again</a>
        </Button>
      ) : null}
    </FormCard>
  );
}

function FormCard({
  title,
  description,
  onSubmit,
  isBusy,
  problem,
  button,
  children,
}: {
  title: string;
  description: string;
  onSubmit: (event: FormEvent) => void;
  isBusy: boolean;
  /** What belongs to none of the fields. */
  problem: string | null;
  button: string;
  children: ReactNode;
}) {
  return (
    <Card className="shadow-none">
      <HelpLayer />
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-6">
          {children}
          <div className="flex gap-4">
            <SaveButton type="submit" disabled={isBusy} problem={problem}>
              {button}
            </SaveButton>
            <Button type="button" variant="outline" asChild>
              <Link href="/credentials">Cancel</Link>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
