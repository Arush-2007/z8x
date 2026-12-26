"use client";

import { MoreVerticalIcon, TrashIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import {
  EmptyView,
  EntityContainer,
  EntityHeader,
  EntityItem,
  EntitySearch,
} from "../components/entity-components";
import { LongText } from "../components/long-text";
import { toast } from "../components/toast";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { useChange } from "../lib/use-change";
import { deleteCredentialAction } from "./actions";
import { DeleteCredentialDialog } from "./delete-credential-dialog";
import { textOfAnswer } from "./login-answers";
import { loginAddress } from "./requests";
import type { ShownLogin } from "./shown-logins";

export interface ListedCredential {
  id: string;
  app: string;
  name: string;
  accountName: string | null;
  /** Such as “5 minutes ago”. */
  created: string;
  updated: string;
  /** When its app last refused it, or null. */
  refused: string | null;
}

type Icons = Record<string, ReactNode>;

export function CredentialsPage({
  logins,
  credentials,
  icons,
  answer,
}: {
  logins: ShownLogin[];
  credentials: ListedCredential[];
  /** By app. */
  icons: Icons;
  /** What came of logging in at an app, when the person just came back. */
  answer: LoginOutcome;
}) {
  const [search, setSearch] = useState("");
  const [deleting, setDeleting] = useState<ListedCredential | null>(null);
  const remove = useChange();
  useLoginAnswer(answer);

  const nameOf = (app: string) =>
    logins.find((login) => login.app === app)?.name ?? app;
  const wanted = search.trim().toLowerCase();
  const isWanted = (...texts: (string | null)[]) =>
    texts.some((text) => text?.toLowerCase().includes(wanted));
  const found = credentials.filter(({ name, accountName, app }) =>
    isWanted(name, accountName, nameOf(app)),
  );
  const apps = logins.filter(({ kind }) => kind === "app");
  const isOfApp = ({ app }: { app: string }) =>
    apps.some((login) => login.app === app);
  const keys = found.filter((credential) => !isOfApp(credential));

  return (
    <EntityContainer
      header={
        <EntityHeader
          title="Credentials"
          description="Create and manage your credentials"
          newButtonHref="/credentials/new"
          newButtonLabel="New credential"
        />
      }
      search={
        <EntitySearch
          value={search}
          onChange={setSearch}
          placeholder="Search credentials"
        />
      }
      pagination={null}
    >
      {apps.length > 0 ? (
        <Section title="Connected apps">
          {apps.flatMap((login) => {
            const accounts = found.filter(({ app }) => app === login.app);
            if (accounts.length > 0) {
              return accounts.map((account) => (
                <AccountRow
                  key={account.id}
                  login={login}
                  account={account}
                  icon={icons[login.app]}
                  onRemove={() => setDeleting(account)}
                />
              ));
            }
            const isConnected = credentials.some(
              ({ app }) => app === login.app,
            );
            return isConnected || !isWanted(login.name) ? (
              []
            ) : (
              <AppRow
                key={login.app}
                icon={icons[login.app]}
                name={login.name}
                status={login.description}
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-full px-4"
                    disabled={!login.isAvailable}
                    asChild={login.isAvailable}
                  >
                    {login.isAvailable ? (
                      <a href={loginAddress(login.app)}>Connect</a>
                    ) : (
                      "Not available yet"
                    )}
                  </Button>
                }
              />
            );
          })}
        </Section>
      ) : null}
      <Section title="API keys">
        {keys.length > 0 ? (
          <div className="flex flex-col gap-y-3.5">
            {keys.map((credential) => (
              <EntityItem
                key={credential.id}
                href={`/credentials/${credential.id}`}
                title={credential.name}
                titleBadge={credential.refused ? <Refused /> : null}
                subtitle={
                  <>
                    {nameOf(credential.app)}
                    {credential.accountName
                      ? ` of ${credential.accountName}`
                      : ""}{" "}
                    &bull; Updated {credential.updated} &bull; Created{" "}
                    {credential.created}
                    {credential.refused
                      ? ` • Refused ${credential.refused}`
                      : ""}
                  </>
                }
                image={<Tile>{icons[credential.app]}</Tile>}
                onRemove={() => setDeleting(credential)}
                isRemoving={remove.isPending && deleting?.id === credential.id}
              />
            ))}
          </div>
        ) : wanted ? (
          <EmptyView message={`No credential has “${search}” in its name.`} />
        ) : (
          <EmptyView
            title="No API keys yet"
            message="Add a key or a password that the nodes of your workflows use, such as the HTTP Request node."
            newButtonLabel="New credential"
            newButtonHref="/credentials/new"
          />
        )}
      </Section>
      {deleting ? (
        <DeleteCredentialDialog
          credential={deleting}
          isDeleting={remove.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            remove.run(
              () => deleteCredentialAction(deleting.id),
              () => {
                toast.success(`Credential "${deleting.name}" removed`);
                setDeleting(null);
              },
            )
          }
        />
      ) : null}
    </EntityContainer>
  );
}

interface LoginOutcome {
  /** Why it did not work: a `LoginAnswer`, or whatever was in the address. */
  login: string | null;
  isConnected: boolean;
  /** What the person did not allow, in words. */
  missing: string | null;
}

/** Long enough to read what to do about it. */
const LONG_MS = 20_000;

/** Says once what came of a login, and takes it out of the address. */
function useLoginAnswer({ login, isConnected, missing }: LoginOutcome) {
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (login === null && !isConnected) return;
    const problem = textOfAnswer(login);
    // The same id, because React may do this twice.
    if (problem) toast.error(problem, { id: "login-answer" });
    else if (isConnected && missing) {
      toast.warning(missing, { id: "login-answer", duration: LONG_MS });
    } else if (isConnected) toast.success("Connected", { id: "login-answer" });
    router.replace(path);
  }, [login, isConnected, missing, router, path]);
}

const Section = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <section aria-label={title} className="flex flex-col gap-3">
    <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {title}
    </h2>
    {children}
  </section>
);

const Tile = ({ children }: { children: ReactNode }) => (
  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10">
    <div className="size-5">{children}</div>
  </div>
);

const Refused = () => (
  <Badge
    variant="outline"
    className="shrink-0 border-destructive/50 font-normal text-destructive text-xs"
  >
    Not accepted
  </Badge>
);

function AppRow({
  icon,
  name,
  badge,
  status,
  action,
}: {
  icon: ReactNode;
  name: string;
  badge?: ReactNode;
  status: ReactNode;
  action: ReactNode;
}) {
  return (
    <Card className="rounded-2xl border-border/70 p-4 shadow-sm">
      <CardContent className="flex flex-row items-center justify-between p-0">
        <div className="flex min-w-0 items-center gap-3">
          <Tile>{icon}</Tile>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <p className="min-w-0 text-base font-medium">
                <LongText label="Name">{name}</LongText>
              </p>
              {badge}
            </div>
            <p className="text-xs text-muted-foreground">
              <LongText label="Details">{status}</LongText>
            </p>
          </div>
        </div>
        <div className="ml-4 shrink-0">{action}</div>
      </CardContent>
    </Card>
  );
}

/** One account at an app. An app may have several. */
function AccountRow({
  login,
  account,
  icon,
  onRemove,
}: {
  login: ShownLogin;
  account: ListedCredential;
  icon: ReactNode;
  onRemove: () => void;
}) {
  const { accountName, name, refused, created } = account;
  const own = name === accountName ? "" : ` as ${accountName ?? name}`;
  return (
    <AppRow
      icon={icon}
      name={name === accountName ? login.name : name}
      badge={refused ? <Refused /> : null}
      status={
        <>
          {name === accountName
            ? `Connected as ${accountName}`
            : `${login.name}, connected${own}`}{" "}
          &bull; {refused ? `Refused ${refused}` : `Since ${created}`}
        </>
      }
      action={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="rounded-full"
              aria-label={`Actions for ${name}`}
            >
              <MoreVerticalIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {login.isAvailable ? (
              <>
                <DropdownMenuItem asChild>
                  <a href={loginAddress(login.app)}>Connect again</a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href={loginAddress(login.app)}>Connect another account</a>
                </DropdownMenuItem>
              </>
            ) : null}
            <DropdownMenuItem asChild>
              <Link href={`/credentials/${account.id}`}>Rename</Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onRemove}>
              <TrashIcon className="size-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  );
}
