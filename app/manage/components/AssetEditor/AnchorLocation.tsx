"use client";

import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, MapPinOff } from "lucide-react";
import { ContentFailureNotice } from "@/app/manage/content/ContentFeedback";
import { ContentSection } from "@/app/manage/content/ContentSection";
import type { ContentActionResult } from "@/app/manage/content/types";
import { useContentAction } from "@/app/manage/content/useContentAction";
import { useManageStore } from "@/app/manage/store";
import { Button } from "@/components/ui/button";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/typography";
import type { AssetDetailDto, GeoCoordinateDto } from "@/lib/content-model/contracts";
import { ActivityLocationMap } from "../activities/ActivityLocationMap";

interface Draft { longitude: string; latitude: string }

const draftOf = (location: GeoCoordinateDto | null): Draft =>
  ({ longitude: location ? String(location.longitude) : "", latitude: location ? String(location.latitude) : "" });

/** `null` clears; `undefined` is an incomplete or out-of-range entry. */
function parseDraft(draft: Draft): GeoCoordinateDto | null | undefined {
  if (!draft.longitude.trim() && !draft.latitude.trim()) return null;
  const longitude = Number(draft.longitude), latitude = Number(draft.latitude);
  if (!draft.longitude.trim() || !draft.latitude.trim() || !Number.isFinite(longitude) || !Number.isFinite(latitude)
    || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) return undefined;
  return { longitude, latitude };
}

const sameLocation = (a: GeoCoordinateDto | null, b: GeoCoordinateDto | null) =>
  a === b || (!!a && !!b && a.longitude === b.longitude && a.latitude === b.latitude);

/**
 * The one spot where a recognition target is recognized (ADR 0002). Reference
 * images include the surroundings, so the coordinate belongs to the target and
 * every map associated with it reads the same value.
 */
export function AnchorLocation({ asset, canEdit, onSave }: {
  asset: AssetDetailDto;
  canEdit: boolean;
  onSave: (location: GeoCoordinateDto | null) => Promise<ContentActionResult>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const action = useContentAction();
  const saved = asset.location;
  const [draft, setDraft] = useState<Draft>(() => draftOf(saved));
  // A save or reload from elsewhere replaces an untouched draft.
  const [base, setBase] = useState(saved);
  if (!sameLocation(base, saved)) {
    setBase(saved);
    setDraft(draftOf(saved));
  }
  const parsed = parseDraft(draft);
  const dirty = parsed === undefined || !sameLocation(parsed, saved);
  const center = useManageStore((state) => state.organizations.find((org) => org.id === asset.organization_id)?.map_center);
  const markers = useMemo(() => [{ id: asset.id, name: asset.name || t("matching.location.marker"), location: parsed ?? null }], [asset.id, asset.name, parsed, t]);
  const disabled = !canEdit || action.pending;

  const save = () => {
    if (parsed === undefined) return;
    void action.run(() => onSave(parsed));
  };

  return (
    <ContentSection
      plain
      title={t("matching.location.title")}
      titleSuffix={<InfoTooltip label={t("matching.location.help")}>{t("matching.location.hint")}</InfoTooltip>}
    >
      <div className="space-y-3 pb-3">
        {!saved && (
          <div role="status" className="flex items-start gap-2 rounded-md border border-dashed px-3 py-2">
            <MapPinOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <Text as="p" variant="bodySm" tone="subdued">{t("matching.location.missing")}</Text>
          </div>
        )}
        <ActivityLocationMap
          markers={markers}
          selectedId={asset.id}
          onSelect={() => {}}
          onLocationChange={(_, location) => setDraft(draftOf(location))}
          center={center}
          disabled={disabled}
          title={t("matching.location.mapTitle")}
        />
        {canEdit && <Text as="p" variant="bodyXs" tone="subdued">{t("matching.location.mapHint")}</Text>}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor={`${id}-longitude`}>{t("activities.longitude")}</Label>
            <Input id={`${id}-longitude`} type="number" step="any" min={-180} max={180} value={draft.longitude} disabled={disabled}
              aria-invalid={parsed === undefined || undefined} onChange={(event) => setDraft({ ...draft, longitude: event.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-latitude`}>{t("activities.latitude")}</Label>
            <Input id={`${id}-latitude`} type="number" step="any" min={-90} max={90} value={draft.latitude} disabled={disabled}
              aria-invalid={parsed === undefined || undefined} onChange={(event) => setDraft({ ...draft, latitude: event.target.value })} />
          </div>
        </div>
        {parsed === undefined && <Text as="p" role="alert" variant="bodyXs" tone="critical">{t("matching.location.invalid")}</Text>}
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" disabled={disabled || !dirty || parsed === undefined} onClick={save}>
              {action.pending && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
              {t("matching.location.save")}
            </Button>
            {dirty && (
              <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setDraft(draftOf(saved))}>{t("matching.location.reset")}</Button>
            )}
            {!dirty && saved && (
              <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setDraft(draftOf(null))}>{t("activities.clearLocation")}</Button>
            )}
          </div>
        )}
        {action.failure && <ContentFailureNotice failure={action.failure} />}
      </div>
    </ContentSection>
  );
}
