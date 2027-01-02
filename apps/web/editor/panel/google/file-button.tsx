"use client";

import {
  CheckIcon,
  ChevronDownIcon,
  Loader2Icon,
  PlusIcon,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "../../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { cn } from "../../../lib/utils";
import { useEditor } from "../../editor-context";
import type { FieldProps } from "../fields/field-props";
import { usePanel } from "../panel-context";
import { PopUp } from "../pop-up";
import type { GoogleFile } from "./picker";
import { type FilesToChoose, filesToChoose, usedFiles } from "./used-files";

/** What the button needs of the chosen file, for any kind of file. */
interface FileState {
  isChoosing: boolean;
  problem: string | null;
  isOtherAccount: boolean;
  /** Opens Google's own window. */
  choose: () => void;
  /** Takes a file that the account of this step has chosen before. */
  take: (file: { id: string; name: string }) => void;
}

/**
 * Shows the chosen file. A click lists the files that the workflow already uses,
 * and only a new one needs Google's own window. Without any, that opens at once.
 */
export function FileButton({
  kind,
  icon,
  value,
  name,
  state: { isChoosing, problem, isOtherAccount, choose, take },
  setting,
  control,
}: {
  /** What people call such a file. */
  kind: GoogleFile;
  icon: ReactNode;
  /** Its id. Empty before one is chosen. */
  value: string;
  name: string;
  state: FileState;
} & Pick<FieldProps<string>, "setting" | "control">) {
  const { account } = usePanel();
  const { session, nodeOf } = useEditor();
  const connectionId = account?.connectionId ?? "";
  const email = account?.chosen?.accountName;
  const answer = account?.answer;
  const files = filesToChoose(
    usedFiles(kind, session.draft.steps, nodeOf),
    { id: value, name, connectionId: isOtherAccount ? "" : connectionId },
    connectionId,
    answer && "saved" in answer ? answer.saved : [],
  );
  const hasList = files.own.length > 0 || files.others.length > 0;
  const button = (props?: ComponentProps<typeof Button>) => (
    <Button
      {...control}
      type="button"
      variant="outline"
      aria-invalid={problem !== null || control["aria-invalid"]}
      aria-label={`${setting.schema.title}: ${name || "none chosen"}`}
      disabled={isChoosing}
      className={cn(
        "h-auto min-h-9 w-full justify-between whitespace-normal rounded-xl px-3 text-left font-normal",
        !name && "text-muted-foreground",
      )}
      {...props}
    >
      {isChoosing ? <Loader2Icon className="size-4 animate-spin" /> : icon}
      <span className="wrap-anywhere min-w-0 flex-1">
        {name || `Select a ${kind}`}
      </span>
      <ChevronDownIcon className="size-4 opacity-50" />
    </Button>
  );
  return (
    <div className="space-y-2" data-problem={problem ?? undefined}>
      <PopUp problem={problem} />
      {hasList ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>{button()}</DropdownMenuTrigger>
          <FileList
            labelledBy={control.id}
            icon={icon}
            files={files}
            chosenId={isOtherAccount ? "" : value}
            onTake={take}
            onChoose={choose}
          />
        </DropdownMenu>
      ) : (
        button({ onClick: choose })
      )}
      {problem ? (
        <p role="alert" className="sr-only">
          {problem}
        </p>
      ) : null}
      {isOtherAccount && name ? (
        <p className="break-words rounded-md border border-destructive/50 p-3 text-sm">
          Another account chose this {kind}. The step can open only what is
          chosen with its own account{email ? `, ${email}` : ""}. Choose the{" "}
          {kind} again.
        </p>
      ) : null}
    </div>
  );
}

function FileList({
  labelledBy,
  icon,
  files: { own, others },
  chosenId,
  onTake,
  onChoose,
}: {
  labelledBy: string;
  icon: ReactNode;
  files: FilesToChoose;
  chosenId: string;
  onTake: FileState["take"];
  onChoose: () => void;
}) {
  return (
    <DropdownMenuContent
      align="start"
      // The button has an id of its own.
      aria-labelledby={labelledBy}
      className="w-96 max-w-[calc(100vw-2rem)] rounded-xl p-1.5"
    >
      {own.length > 0 ? (
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
            Used in this workflow
          </DropdownMenuLabel>
          {own.map(({ id, name, steps }) => {
            const isChosen = id === chosenId;
            return (
              <DropdownMenuItem
                key={id}
                role="menuitemradio"
                aria-checked={isChosen}
                onSelect={() => onTake({ id, name })}
                className={cn(
                  "items-start gap-3 rounded-lg py-2.5",
                  isChosen && "bg-primary/10",
                )}
              >
                <span className="mt-0.5">{icon}</span>
                <span className="wrap-anywhere min-w-0 flex-1">
                  <span
                    className={cn(
                      "block",
                      isChosen && "font-semibold text-primary",
                    )}
                  >
                    {name}
                  </span>
                  <span className="block text-muted-foreground text-xs">
                    {steps.length > 0
                      ? `Used in ${steps.join(", ")}`
                      : "Chosen here, not saved yet"}
                  </span>
                </span>
                {isChosen ? <CheckIcon className="mt-0.5" /> : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
      ) : null}
      {others.map(({ id, name, connectionId, account }) => (
        <p
          key={`${id} ${connectionId}`}
          className="wrap-anywhere px-2 py-2 text-muted-foreground text-xs"
        >
          “{name}” was chosen with {account}. To use it here, switch to that
          account at the top.
        </p>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem
        onSelect={onChoose}
        className="gap-3 rounded-lg py-2.5 font-medium text-primary focus:text-primary"
      >
        <PlusIcon className="text-primary" />
        Choose another from Google Drive
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}
