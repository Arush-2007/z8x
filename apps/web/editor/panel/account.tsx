"use client";

import { Loader2Icon } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";
import { brand } from "../../brand";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { KeyFields } from "../../credentials/key-fields";
import type {
  LoginChoice,
  SavedChoice,
  ShownLogin,
} from "../../credentials/shown-logins";
import { keyTypesOf, useKeyForm } from "../../credentials/use-key-form";
import { Notice, ProblemLine } from "./message";
import { type AccountState, missingScopes } from "./use-account";

/** Not ids, so that they never mean a saved login. */
const NONE = "none";
const NEW = "new";

/**
 * The login that a step uses, for any app: choosing one, making one and
 * repairing one. It knows no app by name.
 */
export function Account({
  account,
  onLogIn,
}: {
  account: AccountState;
  /** Leaves for the app's own login page. */
  onLogIn: () => void;
}) {
  const { answer, need, connectionId, hidesSettings } = account;
  if (!answer) {
    return hidesSettings ? (
      <p className="py-6 text-center text-muted-foreground text-sm">Loading…</p>
    ) : null;
  }
  if ("problem" in answer) {
    return <ProblemLine role="alert">{answer.problem}</ProblemLine>;
  }
  const isGone = connectionId !== null && account.chosen === null;
  const isFirst = answer.saved.length === 0 && !need.optional;
  return (
    <div className="space-y-4">
      {isGone && isFirst ? <Gone /> : null}
      {isFirst ? (
        <NewLogin choice={answer} account={account} onLogIn={onLogIn} />
      ) : (
        <Choice
          choice={answer}
          account={account}
          isGone={isGone}
          onLogIn={onLogIn}
        />
      )}
    </div>
  );
}

const Gone = ({ id }: { id?: string }) => (
  <ProblemLine id={id} data-slot="form-message">
    The login that this step used no longer exists.
  </ProblemLine>
);

/** The saved logins, and what the chosen one lacks. */
function Choice({
  choice,
  account,
  isGone,
  onLogIn,
}: {
  choice: LoginChoice;
  account: AccountState;
  isGone: boolean;
  onLogIn: () => void;
}) {
  const id = useId();
  const [isAdding, setIsAdding] = useState(false);
  const { login, saved } = choice;
  const { need, chosen, choose } = account;
  const isApp = login.kind === "app";
  const none = need.optional && !isGone ? NONE : "";

  const pick = (value: string) => {
    if (value === NEW) return isApp ? onLogIn() : setIsAdding(true);
    setIsAdding(false);
    choose(value === NONE ? null : value);
  };

  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor={id}>{need.optional ? "Login" : "Account"}</Label>
        <Select
          value={isAdding ? NEW : (chosen?.id ?? none)}
          onValueChange={pick}
        >
          <SelectTrigger
            id={id}
            className="w-full"
            aria-invalid={isGone}
            aria-describedby={isGone ? `${id}-gone` : undefined}
          >
            <SelectValue placeholder="Choose an account" />
          </SelectTrigger>
          <SelectContent>
            {need.optional ? (
              <SelectItem value={NONE}>No login</SelectItem>
            ) : null}
            {saved.map((login) => (
              <SelectItem key={login.id} value={login.id}>
                {titleOf(login)}
              </SelectItem>
            ))}
            {!isApp || login.isAvailable ? (
              <SelectItem value={NEW}>
                {need.optional ? "New login…" : "Use another…"}
              </SelectItem>
            ) : null}
          </SelectContent>
        </Select>
        {isGone ? <Gone id={`${id}-gone`} /> : null}
      </div>
      {isAdding ? (
        <NewKey
          login={login}
          account={account}
          onDone={() => setIsAdding(false)}
        />
      ) : chosen ? (
        <Repair
          key={chosen.id}
          choice={choice}
          chosen={chosen}
          account={account}
          onLogIn={onLogIn}
        />
      ) : null}
    </>
  );
}

const titleOf = ({ name, accountName }: SavedChoice) =>
  accountName && accountName !== name ? `${name} (${accountName})` : name;

/** Nothing is saved for this app yet, so there is only one thing to do. */
function NewLogin({
  choice,
  account,
  onLogIn,
}: {
  choice: LoginChoice;
  account: AccountState;
  onLogIn: () => void;
}) {
  const { login } = choice;
  if (login.kind === "key") {
    return <NewKey login={login} account={account} />;
  }
  return (
    <div className="flex justify-center py-6">
      <Button type="button" disabled={!login.isAvailable} onClick={onLogIn}>
        {login.isAvailable
          ? `Log in to ${login.name} or create an account`
          : `${login.name} is not available yet`}
      </Button>
    </div>
  );
}

/** The app refused the login, or it does not allow all that this step does. */
function Repair({
  choice: { login },
  chosen,
  account,
  onLogIn,
}: {
  choice: LoginChoice;
  chosen: SavedChoice;
  account: AccountState;
  onLogIn: () => void;
}) {
  const [isReplacing, setIsReplacing] = useState(false);
  const missing =
    login.kind === "app" ? missingScopes(account.need, chosen) : [];
  if (!chosen.isRefused && missing.length === 0) return null;
  const isKey = login.kind === "key";
  const button = (text: string, onClick: () => void) =>
    isReplacing ? null : (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-2 text-foreground"
        disabled={!login.isAvailable}
        onClick={onClick}
      >
        {text}
      </Button>
    );
  return (
    <>
      {!chosen.isRefused ? (
        <Notice title={`${login.name} permission needed`}>
          <WhatToAllow
            scopes={missing.map((scope) => login.scopeNames[scope] ?? scope)}
          />
          {button("Allow", onLogIn)}
        </Notice>
      ) : isKey ? (
        <Notice title={`${login.name} refused this key`}>
          <p>It may be wrong or expired. Replace it or select another login.</p>
          {button("Replace the key", () => setIsReplacing(true))}
        </Notice>
      ) : (
        <Notice title={`${login.name} refused this connection`}>
          <p>Reconnect this account or select another account above.</p>
          {button("Reconnect", onLogIn)}
        </Notice>
      )}
      {isReplacing ? (
        <NewKey
          login={login}
          account={account}
          connectionId={chosen.id}
          onDone={() => setIsReplacing(false)}
        />
      ) : null}
    </>
  );
}

/** Each name says what is allowed, such as “Send emails from your account”. */
function WhatToAllow({ scopes }: { scopes: string[] }) {
  const [first = ""] = scopes;
  if (scopes.length === 1) {
    return (
      <p>
        Allow {brand.name} to {first.charAt(0).toLowerCase() + first.slice(1)}.
      </p>
    );
  }
  return (
    <>
      <p>Allow {brand.name} to do this:</p>
      <ul className="list-disc pl-5">
        {scopes.map((scope) => (
          <li key={scope}>{scope}</li>
        ))}
      </ul>
    </>
  );
}

/** It opens below the last setting, where the panel may end. */
const show = (form: HTMLElement | null) =>
  form?.scrollIntoView({ block: "nearest" });

/** Pasting a key without leaving the panel. */
function NewKey({
  login,
  account,
  connectionId,
  onDone,
}: {
  login: ShownLogin;
  account: AccountState;
  /** The login that gets the new key. A new one is made without it. */
  connectionId?: string;
  onDone?: () => void;
}) {
  const form = useKeyForm(keyTypesOf([login]), connectionId);
  const save = async () => {
    const id = await form.save();
    if (id === null) return;
    account.added(id);
    onDone?.();
  };
  // It is inside the form of the panel, and a form cannot hold another one.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) {
      return;
    }
    event.preventDefault();
    void save();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own
    <div
      ref={show}
      role="group"
      aria-label={connectionId ? "New key" : "New login"}
      onKeyDown={onKeyDown}
      className="space-y-4 rounded-md border p-4"
    >
      <KeyFields
        form={form}
        withName={connectionId === undefined && !login.hasOwnName}
      />
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={form.isSaving} onClick={save}>
          {form.isSaving ? <Loader2Icon className="animate-spin" /> : null}
          {connectionId ? "Replace the key" : "Save login"}
        </Button>
        {onDone ? (
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </div>
    </div>
  );
}
