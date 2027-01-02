"use client";

import type { WorkflowBox } from "@z8x/core/contracts";
import {
  CheckIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  PencilIcon,
  Trash2Icon,
  UngroupIcon,
} from "lucide-react";
import { AnchoredMenu } from "../components/ui/anchored-menu";
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "../components/ui/dropdown-menu";
import type { MenuProps } from "../components/use-menu";
import { BOX_COLOURS } from "./lib/boxes";

/** Everything that can be done with a box. */
export function BoxMenu({
  box,
  onRename,
  onColour,
  onToggle,
  onUngroup,
  onDelete,
  ...menu
}: MenuProps & {
  box: WorkflowBox;
  onRename: () => void;
  onColour: (colour: WorkflowBox["colour"]) => void;
  onToggle: () => void;
  onUngroup: () => void;
  onDelete: () => void;
}) {
  return (
    <AnchoredMenu {...menu} label={box.name} align="end" className="box-menu">
      <DropdownMenuItem onClick={onRename}>
        <PencilIcon />
        Rename
      </DropdownMenuItem>
      <DropdownMenuRadioGroup
        aria-label="Colour"
        className="box-colours"
        value={box.colour}
        onValueChange={(colour) => onColour(colour as WorkflowBox["colour"])}
      >
        {Object.entries(BOX_COLOURS).map(([colour, name]) => (
          <DropdownMenuRadioItem
            key={colour}
            value={colour}
            aria-label={name}
            title={name}
            data-colour={colour}
            // The box shows the colour at once, so more can be tried.
            onSelect={(event) => event.preventDefault()}
          >
            {colour === box.colour && <CheckIcon />}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuItem onClick={onToggle}>
        {box.isFolded ? <ChevronsUpDownIcon /> : <ChevronsDownUpIcon />}
        {box.isFolded ? "Open" : "Fold"}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={onUngroup}>
        <UngroupIcon />
        Ungroup
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={onDelete}>
        <Trash2Icon />
        Delete with its steps
      </DropdownMenuItem>
    </AnchoredMenu>
  );
}
