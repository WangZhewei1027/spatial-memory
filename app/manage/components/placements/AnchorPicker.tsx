"use client";

import { useState } from "react";
import { Anchor, Check, ChevronDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Text } from "@/components/ui/typography";
import type { PlacementAnchorDto } from "@/lib/content-model/contracts";
import { usePlacementMap } from "./PlacementMapContext";

const NONE = "__none__";

interface AnchorOption {
  id: string;
  name: string | null;
  located: boolean;
  archived: boolean;
}

/**
 * Searchable list of every recognition target of the team (ADR 0003). Choosing
 * one mounts the content; the map needs no separate association. `current` is
 * the saved mount, which may be archived and is then shown but not offered.
 */
export function AnchorPicker({ id, value, current, disabled, onChange }: {
  id: string;
  value: string | null;
  current: PlacementAnchorDto | null;
  disabled: boolean;
  onChange: (anchorId: string | null) => void;
}) {
  const { tx, anchors, anchorsStatus, anchorsError, reloadAnchors } = usePlacementMap();
  const [open, setOpen] = useState(false);
  const options: AnchorOption[] = anchors.map((anchor) => ({ id: anchor.id, name: anchor.name, located: !!anchor.location, archived: false }));
  const selected = !value ? null
    : options.find((option) => option.id === value)
      ?? (current?.id === value ? { id: current.id, name: current.name, located: !!current.location, archived: current.archived } : null);
  const label = tx("contentModel.integration.map.field.anchor");
  const search = tx("contentModel.integration.map.field.anchorSearch");
  const nameOf = (option: AnchorOption) => option.name || tx("contentModel.integration.map.anchors.unnamed");
  const pick = (next: string | null) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" disabled={disabled}
          aria-describedby={`${id}-value`} className="w-full min-w-0 justify-between px-3 font-normal">
          <span id={`${id}-value`} className="flex min-w-0 items-center gap-1.5">
            {selected && <Anchor className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />}
            <span className={value ? "truncate" : "truncate text-muted-foreground"}>
              {selected ? nameOf(selected) : value ? tx("contentModel.integration.map.field.anchorOther") : tx("contentModel.integration.map.field.anchorNone")}
            </span>
            {selected && <OptionState option={selected} />}
          </span>
          <ChevronDown aria-hidden className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label={label} align="start" collisionPadding={8}
        className="flex max-h-[var(--radix-popover-content-available-height)] w-[var(--radix-popover-trigger-width)] min-w-64 p-0">
        <Command label={search} className="h-auto min-h-0"
          filter={(itemValue, query, [name] = []) => itemValue === NONE || name?.toLowerCase().includes(query.trim().toLowerCase()) ? 1 : 0}>
          <CommandInput placeholder={search} />
          <CommandList label={label} className="min-h-0 max-h-64 overscroll-contain">
            {anchorsStatus === "loading" ? (
              <div role="status" className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />{tx("contentModel.integration.map.field.anchorLoading")}
              </div>
            ) : anchorsStatus === "error" ? (
              <div role="alert" className="space-y-2 px-3 py-2">
                <Text as="p" variant="bodySm" tone="critical">{anchorsError ?? tx("contentModel.integration.map.field.anchorLoadFailed")}</Text>
                <Button type="button" size="sm" variant="outline" onClick={reloadAnchors}>{tx("contentModel.integration.map.action.retry")}</Button>
              </div>
            ) : (
              <>
                <CommandEmpty>{tx("contentModel.integration.map.field.anchorNoMatch")}</CommandEmpty>
                <CommandGroup>
                  <CommandItem value={NONE} onSelect={() => pick(null)}>
                    <span className="min-w-0 flex-1 truncate">{tx("contentModel.integration.map.field.anchorNone")}</span>
                    {!value && <Check aria-hidden />}
                  </CommandItem>
                  {options.map((option) => (
                    <CommandItem key={option.id} value={option.id} keywords={[option.name ?? ""]} onSelect={() => pick(option.id)}>
                      <Anchor className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                      <span className="min-w-0 flex-1 truncate" title={nameOf(option)}>{nameOf(option)}</span>
                      <OptionState option={option} />
                      {option.id === value && <Check aria-hidden />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function OptionState({ option }: { option: AnchorOption }) {
  const { tx } = usePlacementMap();
  if (option.archived) return <span className="shrink-0 text-xs text-muted-foreground">· {tx("contentModel.integration.map.field.anchorArchived")}</span>;
  if (!option.located) return <span className="shrink-0 text-xs text-muted-foreground">· {tx("contentModel.integration.map.field.anchorNoLocation")}</span>;
  return null;
}
