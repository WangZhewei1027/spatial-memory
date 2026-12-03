"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { PlacementDto } from "@/lib/content-model/contracts";
import { cn } from "@/lib/utils";
import { Focus, MapPin } from "lucide-react";
import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { usePlacementStore } from "../../lib/placement-store";
import { isMappable, placementDisplayName, placementFileType, placementScopeKey, placementContentOf } from "../../lib/placement-to-viewer";
import { contentType } from "../../lib/content-mappers";
import type { Tag } from "../../types";
import { ContentThumbnail } from "../../content/ContentThumbnail";
import { placementThumbnailOf } from "./placement-utils";
import { usePlacementMap } from "./PlacementMapContext";

interface PlacementCardProps {
  placement: PlacementDto;
  tags: Tag[];
  selected: boolean;
  selectMode: boolean;
  checked: boolean;
  onSelect: (placement: PlacementDto) => void;
}

/** One placement row: identity, current content, status and discovery facts. */
export function PlacementCard({ placement, tags, selected, selectMode, checked, onSelect }: PlacementCardProps) {
  const { t } = useTranslation();
  const { tx, focusPlacement, organizationId, workspaceId } = usePlacementMap();
  const contents = usePlacementStore((state) => state.placementContents);
  const hasDraft = usePlacementStore((state) => !!state.placementDrafts[placement.id]);
  const content = placementContentOf(placement, contents, placementScopeKey(organizationId, workspaceId));
  const name = placementDisplayName(placement);
  const type = placementFileType(placement);
  const mappable = isMappable(placement);

  const focus = (event: MouseEvent) => {
    event.stopPropagation();
    focusPlacement(placement);
  };

  return (
    <div
      id={`placement-card-${placement.id}`}
      role="button"
      tabIndex={0}
      aria-pressed={selectMode ? checked : selected}
      onClick={() => onSelect(placement)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(placement);
        }
      }}
      className={cn(
        "flex cursor-pointer items-center gap-2 border-l px-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        selected ? "border-l-primary bg-primary/10" : "border-l-transparent hover:bg-muted/50",
      )}
    >
      {selectMode && <Checkbox checked={checked} tabIndex={-1} aria-hidden className="shrink-0" />}
      <ContentThumbnail type={type === "scene" ? "scene" : contentType(type)} thumbnailUrl={placementThumbnailOf(content)} textExcerpt={content?.kind === "asset" && content.payload.kind === "text" ? content.payload.text : null} name={name} className="size-12 [&_svg]:size-5" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="truncate text-xs font-medium leading-tight" title={name}>{name}</p>
        <div className="flex flex-wrap items-center gap-1">
          <Badge variant="secondary" className="px-1.5 py-0 text-xs">{tx(`contentModel.integration.map.type.${type}`)}</Badge>
          {hasDraft && <Badge variant="outline" className="text-warning">{tx("contentModel.integration.map.editor.unsaved")}</Badge>}
          {placement.status !== "active" && (
            <Badge variant="outline" className="px-1.5 py-0 text-xs">{t(`contentModel.placement.status.${placement.status}`)}</Badge>
          )}

        </div>
        {placement.tag_ids.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {placement.tag_ids.map((id) => {
              const tag = tags.find((item) => item.id === id);
              return tag ? <span key={id} className="size-2 rounded-full" style={{ backgroundColor: tag.color }} title={tag.name} /> : null;
            })}
          </div>
        )}
      </div>
      {mappable ? (
        <Button variant="ghost" size="sm" className="size-9 shrink-0 p-0 md:size-7" onClick={focus} aria-label={tx("contentModel.integration.map.card.focus")} title={tx("contentModel.integration.map.card.focus")}>
          <Focus className="size-4" aria-hidden />
        </Button>
      ) : (
        <span className="shrink-0 text-muted-foreground" title={tx(type === "anchor" ? "contentModel.integration.map.card.noAnchorLocation" : "contentModel.integration.map.card.noLocation")}>
          <MapPin className="size-4 opacity-40" aria-hidden />
          <span className="sr-only">{tx(type === "anchor" ? "contentModel.integration.map.card.noAnchorLocation" : "contentModel.integration.map.card.noLocation")}</span>
        </span>
      )}
    </div>
  );
}
