"use client";

import { ContentEmptyState, ContentErrorState, ContentListSkeleton } from "@/app/manage/content/ContentFeedback";
import { Card } from "@/components/ui/card";
import type { PlacementDto } from "@/lib/content-model/contracts";
import { useEffect, useMemo, useState } from "react";
import { usePlacementStore } from "../../lib/placement-store";
import { placementFileType } from "../../lib/placement-to-viewer";
import { PlacementCard } from "./PlacementCard";
import { PlacementListHeader } from "./PlacementListHeader";
import { usePlacementMap } from "./PlacementMapContext";

/**
 * Map content. Recognition targets are mounted from content (ADR 0003) and
 * activities open from the map header.
 */
export function PlacementList({ visible }: { visible: PlacementDto[] }) {
  const { tx, tags, setViewerSelection } = usePlacementMap();
  const placements = usePlacementStore((state) => state.placements);
  const status = usePlacementStore((state) => state.status);
  const error = usePlacementStore((state) => state.error);
  const selectedId = usePlacementStore((state) => state.selectedPlacementId);
  const checkedIds = usePlacementStore((state) => state.selectedPlacementIds);
  const [selectMode, setSelectMode] = useState(false);

  const fileTypes = useMemo(() => [...new Set(placements.map(placementFileType))].sort(), [placements]);

  // Map clicks select a row: scroll it into view.
  useEffect(() => {
    if (!selectedId) return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(`placement-card-${selectedId}`);
      element?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId]);

  const toggleSelectMode = () => {
    setSelectMode((value) => !value);
    usePlacementStore.getState().setSelectedPlacementIds([]);
    setViewerSelection([]);
  };

  const onSelect = (placement: PlacementDto) => {
    const store = usePlacementStore.getState();
    if (!selectMode) {
      store.selectPlacement(placement.id);
      return;
    }
    const ids = store.selectedPlacementIds.includes(placement.id)
      ? store.selectedPlacementIds.filter((id) => id !== placement.id)
      : [...store.selectedPlacementIds, placement.id];
    store.setSelectedPlacementIds(ids);
    setViewerSelection(ids);
  };

  const rows = visible;
  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <PlacementListHeader shownCount={visible.length} totalCount={placements.length} fileTypes={fileTypes} selectMode={selectMode} onToggleSelectMode={toggleSelectMode} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {status === "loading" && !placements.length ? (
          <ContentListSkeleton label={tx("contentModel.integration.map.list.loading")} rows={4} />
        ) : status === "error" ? (
          <ContentErrorState message={error ?? undefined} onRetry={() => usePlacementStore.getState().requestReload()} />
        ) : rows.length === 0 ? (
          <ContentEmptyState
            title={tx(placements.length ? "contentModel.integration.map.list.noMatch" : "contentModel.integration.map.list.empty.placements")}
            description={tx(placements.length ? "contentModel.integration.map.list.noMatchHint" : "contentModel.integration.map.list.emptyHint")}
          />
        ) : (
          <div className="divide-y">
            {rows.map((placement) => (
              <PlacementCard
                key={placement.id}
                placement={placement}
                tags={tags}
                selected={selectedId === placement.id}
                selectMode={selectMode}
                checked={checkedIds.includes(placement.id)}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
