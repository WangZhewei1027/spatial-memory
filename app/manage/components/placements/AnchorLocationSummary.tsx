"use client";

import Link from "next/link";
import { ExternalLink, MapPin, MapPinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { Text } from "@/components/ui/typography";
import type { GeoCoordinateDto } from "@/lib/content-model/contracts";
import { teamHref } from "../../lib/content-context";
import { usePlacementMap } from "./PlacementMapContext";

/**
 * Read-only view of a recognition target's own coordinate (ADR 0002). Every map
 * associated with the target reads it; it is edited in the target library.
 */
export function AnchorLocationSummary({ assetId, location }: { assetId: string; location: GeoCoordinateDto | null }) {
  const { tx, organizationId } = usePlacementMap();
  return (
    <section className="space-y-1.5" data-anchor-location>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Text as="h3" variant="bodyXs" fontWeight="semibold">{tx("contentModel.integration.map.anchorLocation.title")}</Text>
          <InfoTooltip label={tx("contentModel.integration.map.anchorLocation.help")}>{tx("contentModel.integration.map.anchorLocation.hint")}</InfoTooltip>
        </div>
        <Button variant="outline" size="sm" className="shrink-0 gap-1 px-2" asChild>
          <Link href={teamHref(`/manage/anchors/${assetId}`, organizationId)} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-4" aria-hidden />{tx("contentModel.integration.map.anchorLocation.edit")}
          </Link>
        </Button>
      </div>
      {location ? (
        <Text as="p" variant="bodySm" className="flex items-center gap-1.5 tabular-nums">
          <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          {tx("contentModel.integration.map.anchorLocation.value", { longitude: location.longitude.toFixed(6), latitude: location.latitude.toFixed(6) })}
        </Text>
      ) : (
        <Text as="p" role="status" variant="bodySm" tone="warning" className="flex items-start gap-1.5">
          <MapPinOff className="mt-0.5 size-4 shrink-0" aria-hidden />
          {tx("contentModel.integration.map.anchorLocation.missing")}
        </Text>
      )}
    </section>
  );
}
