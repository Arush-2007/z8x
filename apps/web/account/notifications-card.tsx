"use client";

import { BellIcon } from "lucide-react";
import { useOptimistic } from "react";
import { toast } from "../components/toast";
import { Label } from "../components/ui/label";
import { Switch } from "../components/ui/switch";
import { useChange } from "../lib/use-change";
import { saveFailureEmailsAction } from "./actions";
import { SectionCard } from "./section-card";

export function NotificationsCard({ isOn }: { isOn: boolean }) {
  const { isPending, run } = useChange();
  const [shown, show] = useOptimistic(isOn);
  return (
    <SectionCard
      icon={BellIcon}
      title="Notifications"
      description="Choose when Guideboard emails you about your workflows."
    >
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <Label htmlFor="failure-emails">Email me when a workflow fails</Label>
          <p id="failure-emails-help" className="text-sm text-muted-foreground">
            Get an email naming the failing step and the error, at most once an
            hour for each workflow.
          </p>
        </div>
        <Switch
          id="failure-emails"
          aria-describedby="failure-emails-help"
          checked={shown}
          disabled={isPending}
          onCheckedChange={(checked) =>
            run(
              () => {
                show(checked);
                return saveFailureEmailsAction(checked);
              },
              () => toast.success("Notification settings saved"),
            )
          }
        />
      </div>
    </SectionCard>
  );
}
