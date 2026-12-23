"use client";

import { MonitorSmartphoneIcon } from "lucide-react";
import { toast } from "../components/toast";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { useChange } from "../lib/use-change";
import { endOtherSessionsAction, endSessionAction } from "./actions";
import { SectionCard } from "./section-card";

export interface ListedSession {
  id: string;
  /** Such as “Chrome on Windows”. */
  device: string;
  ipAddress: string | null;
  /** Such as “5 minutes ago”. */
  signedIn: string;
  isThisDevice: boolean;
}

export function SessionsCard({ sessions }: { sessions: ListedSession[] }) {
  const { isPending, run } = useChange();
  return (
    <SectionCard
      icon={MonitorSmartphoneIcon}
      title="Active sessions"
      description="Devices currently signed in to your account."
      className="divide-y"
      action={
        sessions.length > 1 && (
          <Button
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={() =>
              run(endOtherSessionsAction, () =>
                toast.success("Signed out everywhere else"),
              )
            }
          >
            {isPending ? "Signing out…" : "Sign out everywhere else"}
          </Button>
        )
      }
    >
      {sessions.map((session) => (
        <SessionRow key={session.id} session={session} />
      ))}
    </SectionCard>
  );
}

function SessionRow({ session }: { session: ListedSession }) {
  const { id, device, ipAddress, signedIn, isThisDevice } = session;
  const { isPending, run } = useChange();
  return (
    <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium">{device}</p>
          {isThisDevice && (
            <Badge
              variant="secondary"
              className="text-emerald-600 dark:text-emerald-400"
            >
              This device
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {ipAddress && `${ipAddress} · `}
          Signed in {signedIn}
        </p>
      </div>
      {!isThisDevice && (
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
          disabled={isPending}
          onClick={() =>
            run(
              () => endSessionAction(id),
              () => toast.success("Device signed out"),
            )
          }
        >
          {isPending ? "Signing out…" : "Sign out"}
        </Button>
      )}
    </div>
  );
}
