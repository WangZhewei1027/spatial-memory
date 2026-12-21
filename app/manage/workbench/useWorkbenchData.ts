"use client";

import { useCallback, useEffect, useMemo } from "react";
import type { AssetDto, SceneSummaryDto } from "@/lib/content-model/contracts";
import type { ContentLibraryKind, WorkbenchFilters, WorkbenchItem } from "../content/types";
import { getTeamLibraryPage, organizationApi } from "../lib/content-api";
import { isLibraryAsset, toWorkbenchAsset, toWorkbenchScene } from "../lib/content-mappers";
import { useLibraryPages, useLibrarySearch } from "./useLibraryPages";
import { subscribeContentChanges } from "../lib/content-events";

const NO_PEOPLE = new Map();

export function useWorkbenchData(organizationId: string, kind: ContentLibraryKind, filters: WorkbenchFilters, active: boolean) {
  const q = useLibrarySearch(filters.query.trim());
  const { state, type } = filters;
  const load = useCallback((offset: number, limit: number, signal: AbortSignal) => {
    const query = { q, state, limit, offset };
    if (kind === "scene") return getTeamLibraryPage(organizationId, "scenes", query, signal);
    return organizationApi.assets(organizationId, { ...query, view: "all", file_type: kind === "anchor" ? "anchor" : type === "all" ? undefined : type }, signal);
  }, [organizationId, kind, q, state, type]);
  const list = useLibraryPages<AssetDto | SceneSummaryDto>(active ? load : null);
  useEffect(() => active && kind !== "scene" ? subscribeContentChanges(list.refresh) : undefined, [active, kind, list.refresh]);
  const items = useMemo(() => list.items.flatMap((row): WorkbenchItem[] => {
    if ("file_type" in row) return (kind === "anchor" ? row.file_type === "anchor" : isLibraryAsset(row)) ? [toWorkbenchAsset(row)] : [];
    return [toWorkbenchScene(row, NO_PEOPLE)];
  }), [list.items, kind]);

  // A newly saved model can precede its cover. Revalidate in place, without
  // resetting scroll or continuously polling historical missing files.
  const latestUncovered = items.reduce((latest, item) =>
    item.kind === "asset" && item.type === "model" && !item.thumbnailUrl && item.state === "active"
      ? Math.max(latest, Date.parse(item.updatedAt) || 0) : latest, 0);
  const refresh = list.refresh;
  useEffect(() => {
    if (!active || Date.now() - latestUncovered > 300_000) return;
    const timers = [5, 12, 25, 50, 100, 180].map((seconds) => setTimeout(() => {
      if (!document.hidden) refresh();
    }, seconds * 1000));
    return () => timers.forEach(clearTimeout);
  }, [active, latestUncovered, refresh]);

  return { ...list, items, sceneLock: (id: string) => list.items.find(item => item.id === id)?.lock_version ?? 0 };
}
