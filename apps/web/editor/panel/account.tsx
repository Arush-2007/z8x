"use client";

import { CircleAlert, Loader2Icon } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "../../components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { KeyFields, SaveButton } from "../../credentials/key-fields";
import type {
  LoginChoice,
  SavedChoice,
  ShownLogin,
} from "../../credentials/shown-logins";
import { keyTypesOf, useKeyForm } from "../../credentials/use-key-form";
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
  header,
  onLogIn,
}: {
  account: AccountState;
  header: HTMLElement | null;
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
    return (
      <p role="alert" className="text-destructive text-sm">
        {answer.problem}
      </p>
    );
  }
  const isGone = connectionId !== null && account.chosen === null;
  const isFirst = answer.saved.length === 0 && !need.optional;
  return (
    <div className="space-y-4 empty:hidden">
      {isGone && isFirst ? <Gone /> : null}
      {isFirst ? (
        <NewLogin choice={answer} account={account} onLogIn={onLogIn} />
      ) : (
        <Choice
          choice={answer}
          account={account}
          isGone={isGone}
          header={header}
          onLogIn={onLogIn}
        />
      )}
    </div>
  );
}

const Gone = ({ id }: { id?: string }) => (
  <p id={id} data-slot="form-message" className="text-destructive text-sm">
    The login that this step used no longer exists.
  </p>
);

/** The saved logins, and what the chosen one lacks. */
function Choice({
  choice,
  account,
  isGone,
  header,
  onLogIn,
}: {
  choice: LoginChoice;
  account: AccountState;
  isGone: boolean;
  header: HTMLElement | null;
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

  const pill = saved.length > 0 && header;
  const address = chosen?.accountName || chosen?.name;
  const menu = (
    <Select value={isAdding ? NEW : (chosen?.id ?? none)} onValueChange={pick}>
      <SelectTrigger
        id={id}
        aria-label={need.optional ? "Login" : "Account"}
        className={pill ? "account-pill max-w-full" : "w-full"}
        aria-invalid={isGone}
        aria-describedby={isGone ? `${id}-gone` : undefined}
      >
        {pill && address && !isAdding ? (
          <>
            <span
              aria-hidden
              className="grid size-6 shrink-0 place-items-center rounded-full bg-emerald-500/10 font-semibold text-emerald-700 text-xs dark:text-emerald-300"
            >
              <span
                data-initial={address.charAt(0).toUpperCase()}
                className="before:content-[attr(data-initial)]"
              />
            </span>
            <span className="min-w-0 wrap-anywhere">{address}</span>
          </>
        ) : (
          <SelectValue placeholder="Choose an account" />
        )}
      </SelectTrigger>
      <SelectContent>
        {need.optional ? <SelectItem value={NONE}>No login</SelectItem> : null}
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
  );
  return (
    <>
      {pill ? (
        createPortal(menu, pill)
      ) : (
        <div className="grid gap-2">
          <span className="text-muted-foreground text-sm">Login</span>
          {menu}
        </div>
      )}
      {isGone ? <Gone id={`${id}-gone`} /> : null}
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
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
      {chosen.isRefused ? (
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <CircleAlert className="size-4 shrink-0 text-destructive" />
          <div className="wrap-anywhere">
            <strong>
              {isKey
                ? "This login no longer works"
                : `${login.name} account disconnected`}
            </strong>
            <p className="text-muted-foreground">
              {isKey
                ? "This login was not accepted the last time. The key may be wrong or expired."
                : `${login.name} no longer accepts this login.`}
            </p>
          </div>
        </div>
      ) : (
        <>
          <p>This step needs more than you have allowed:</p>
          <ul className="list-disc break-words pl-5 text-muted-foreground">
            {missing.map((scope) => (
              <li key={scope}>{login.scopeNames[scope] ?? scope}</li>
            ))}
          </ul>
        </>
      )}
      {isReplacing ? (
        <NewKey
          login={login}
          account={account}
          connectionId={chosen.id}
          onDone={() => setIsReplacing(false)}
        />
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!login.isAvailable}
          onClick={() => (isKey ? setIsReplacing(true) : onLogIn())}
        >
          {isKey ? "Replace the key" : chosen.isRefused ? "Reconnect" : "Allow"}
        </Button>
      )}
    </div>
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
      className="space-y-4"
    >
      <KeyFields
        form={form}
        withName={connectionId === undefined && !login.hasOwnName}
      />
      <div className="flex gap-2">
        <SaveButton
          type="button"
          size="sm"
          disabled={form.isSaving}
          onClick={save}
          problem={form.problem}
        >
          {form.isSaving ? <Loader2Icon className="animate-spin" /> : null}
          {connectionId ? "Replace the key" : "Save login"}
        </SaveButton>
        {onDone ? (
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </div>
    </div>
  );
}
