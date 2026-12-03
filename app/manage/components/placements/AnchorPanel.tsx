"use client";

import { ContentNotice } from "@/app/manage/content/ContentFeedback";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/typography";
import { ExternalLink, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ContentThumbnail } from "../../content/ContentThumbnail";
import { teamHref } from "../../lib/content-context";
import { thumbnailOf } from "../../lib/content-mappers";
import { placementApi } from "../../lib/content-api";
import { errorMessage } from "../../lib/content-errors";
import { usePlacementStore } from "../../lib/placement-store";
import { placementDisplayName } from "../../lib/placement-to-viewer";
import { MatchingPointAttachments } from "../AssetEditor/MatchingPointAttachments";
import { AnchorLocationSummary } from "./AnchorLocationSummary";
import { usePlacementMap } from "./PlacementMapContext";
import { anchorChangeRequest } from "./placement-utils";

/**
 * A team recognition target as this map uses it (ADR 0003): its own coordinate
 * and the content of this map mounted on it. The target's identity, reference
 * photos, coordinate and lifecycle are edited in its team library.
 */
export function AnchorPanel({ anchorId }: { anchorId: string }) {
  const { t } = useTranslation();
  const { tx, organizationId, anchors, workspaceCanEdit, canWrite } = usePlacementMap();
  const placements = usePlacementStore((state) => state.placements);
  const detail = usePlacementStore((state) => state.assetDetails[anchorId]);
  const [attaching, setAttaching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The library list holds unarchived targets; a mount also carries its target's summary.
  const listed = anchors.find((item) => item.id === anchorId) ?? null;
  const summary = useMemo(() => placements.find((placement) => placement.anchor?.id === anchorId)?.anchor ?? null, [placements, anchorId]);
  const target = detail ?? listed;
  const name = target?.name ?? summary?.name ?? null;
  const location = target ? target.location ?? null : summary?.location ?? null;
  const archived = target ? target.state === "archived" : !!summary?.archived;
  const known = !!target || !!summary;

  const children = useMemo(() => placements.filter((placement) => placement.anchor_id === anchorId && placement.status !== "archived"), [placements, anchorId]);
  const available = useMemo(
    () => placements.filter((placement) => !placement.anchor_id && placement.status !== "archived" && canWrite(placement)),
    [placements, canWrite],
  );

  const attach = async (placementId: string, next: string | null) => {
    const placement = placements.find((item) => item.id === placementId);
    if (!placement || !canWrite(placement)) {
      setError(tx("contentModel.integration.map.anchors.childReadOnly"));
      return;
    }
    setAttaching(true);
    setError(null);
    try {
      const { request, pausedOnDetach } = anchorChangeRequest(placement, next);
      const updated = await placementApi.update(placement.id, request);
      const store = usePlacementStore.getState();
      store.upsertPlacements([updated]);
      if (pausedOnDetach) {
        store.setNotice({ tone: "warning", message: tx("contentModel.integration.map.anchors.detachedToPaused", { name: placementDisplayName(updated) }) });
      }
    } catch (failure) {
      setError(errorMessage(failure, tx));
    } finally {
      setAttaching(false);
    }
  };

  const label = (placement: (typeof placements)[number]) => ({ id: placement.id, name: placementDisplayName(placement) });

  return (
    <Card className="overflow-hidden" data-anchor-panel>
      <div className="flex items-center gap-2 border-b p-2">
        <ContentThumbnail type="anchor" name={name || ""} thumbnailUrl={thumbnailOf(target)} className="size-10" />
        <div className="min-w-0 flex-1">
          <Text as="h2" variant="bodySm" fontWeight="semibold" truncate>{name || tx("contentModel.integration.map.anchors.unnamed")}</Text>
          <Text as="p" variant="bodyXs" tone="subdued">{t("contentModel.library.anchor.mapMounts")}</Text>
        </div>
        <Button variant="ghost" size="icon" asChild><Link href={teamHref(`/manage/anchors/${anchorId}`, organizationId)} target="_blank" rel="noopener noreferrer" aria-label={t("contentModel.library.anchor.edit")} title={t("contentModel.library.anchor.edit")}><ExternalLink className="size-4" aria-hidden /></Link></Button>
        <Button variant="ghost" size="icon" onClick={() => usePlacementStore.getState().selectAnchor(null)} aria-label={tx("contentModel.integration.map.action.close")}>
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      <div className="space-y-3 p-2">
        {!known && <ContentNotice title={tx("contentModel.integration.map.anchors.missing")} />}
        {known && <AnchorLocationSummary assetId={anchorId} location={location} />}
        {archived && <ContentNotice tone="warning" title={tx("contentModel.integration.map.anchors.archived")} />}
        <MatchingPointAttachments
          canManage={workspaceCanEdit && known && !archived}
          childrenAssets={children.map(label)}
          availableAssets={available.map(label)}
          attaching={attaching}
          error={error}
          onAttach={(id) => void attach(id, anchorId)}
          onDetach={(id) => void attach(id, null)}
        />
      </div>
    </Card>
  );
}
