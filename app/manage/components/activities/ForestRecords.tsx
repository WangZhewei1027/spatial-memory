"use client";

import Image from "next/image";
import { RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DEFAULT_FOREST_TITLE, type ActivityDto, type ForestRecordDto } from "@/lib/activities/contracts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { ContentEmptyState, ContentErrorState, ContentListSkeleton } from "../../content/ContentFeedback";
import { activityApi } from "../../lib/activity-api";
import { useActivityQuery } from "./useActivityQuery";
import { ActivityFailure } from "./ActivityFeedback";

const filters = ["all", "tree", "leaf", "reported"] as const;
const pageSize = 25;

export function ForestRecords({ activity }: { activity: ActivityDto }) {
  const { t, i18n } = useTranslation();
  const [filter, setFilter] = useState<string>("all");
  const [placement, setPlacement] = useState("all");
  const [offset, setOffset] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: "nearest" }); }, [error]);
  const load = useCallback((signal: AbortSignal) => activityApi.forestRecords(activity.id, signal), [activity.id]);
  const records = useActivityQuery(activity.id, load);
  const loadPlacements = useCallback((signal: AbortSignal) => activityApi.placements(activity.id, signal), [activity.id]);
  const placements = useActivityQuery(activity.id, loadPlacements);
  const editable = activity.capabilities.can_edit && activity.state === "active";
  const disabled = pending !== null;
  const rows = (records.data ?? []).filter(row => (row.kind === "tree" || row.kind === "leaf")
    && (placement === "all" || placement === row.placement_id) && (filter === "all" || (filter === "reported" ? row.reports > 0 : filter === row.kind)));
  const start = Math.min(offset, Math.floor(Math.max(0, rows.length - 1) / pageSize) * pageSize);
  const reload = () => { setError(null); records.reload(); };
  const moderate = async (record: ForestRecordDto) => {
    if (disabled || !editable) return;
    setPending(record.id); setError(null);
    try {
      await activityApi.moderateForest(activity.id, record, record.status === "visible" ? "hidden" : "visible");
    } catch (failure) { setError(failure); }
    finally { setPending(null); }
  };
  const dateFormat = new Intl.DateTimeFormat(i18n.language.startsWith("en") ? "en" : "zh-CN", { dateStyle: "medium", timeStyle: "short" });

  return <section className="space-y-4">
    <div className="flex items-center justify-between gap-2">
      <Text as="h2" variant="bodyMd" fontWeight="semibold">{t("activities.forest.moderation")}</Text>
      <Button size="icon" variant="ghost" aria-label={t("activities.forest.refresh")} disabled={disabled} onClick={reload}><RotateCw aria-hidden /></Button>
    </div>
    <Select value={filter} disabled={disabled} onValueChange={value => { setOffset(0); setFilter(value); }}>
      <SelectTrigger className="w-full" aria-label={t("activities.forest.filter")}><SelectValue /></SelectTrigger>
      <SelectContent>{filters.map(kind => <SelectItem key={kind} value={kind}>{t(`activities.forest.kinds.${kind}`)}</SelectItem>)}</SelectContent>
    </Select>
    {(placements.data?.length ?? 0) > 1 && <Select value={placement} disabled={disabled} onValueChange={value => { setOffset(0); setPlacement(value); }}>
      <SelectTrigger className="w-full" aria-label={t("activities.filterPlacement")}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{t("activities.allPlacements")}</SelectItem>
        {placements.data?.map(row => <SelectItem key={row.id} value={row.id}>{row.workspace_name} · {row.id.slice(0, 8)}</SelectItem>)}
      </SelectContent>
    </Select>}
    {!!error && <div ref={errorRef}><ActivityFailure error={error} onReload={reload} /></div>}
    {records.loading ? <ContentListSkeleton label={t("activities.loading")} /> : records.error ? <ContentErrorState onRetry={reload} />
      : !rows.length ? <ContentEmptyState title={t("activities.noRecords")} /> : <div className="divide-y">
        {rows.slice(start, start + pageSize).map(row => {
          const site = activity.points.find(point => point.id === row.point_id);
          const map = placements.data?.find(entry => entry.id === row.placement_id);
          return <article key={row.id} className="space-y-2 py-4 first:pt-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{t(`activities.forest.kinds.${row.kind}`)}</Badge>
              <Badge variant="outline">{t(`activities.forest.states.${row.status}`)}</Badge>
              {row.reports > 0 && <Badge variant="destructive">{t("activities.forest.reports", { count: row.reports })}</Badge>}
            </div>
            <Text as="p" variant="bodySm" tone="subdued" breakWord>
              {[map?.workspace_name ?? row.placement_id.slice(0, 8), site?.name, row.kind === "leaf" && row.tree_title !== DEFAULT_FOREST_TITLE ? row.tree_title : null].filter(Boolean).join(" · ")}
            </Text>
            {(row.kind === "leaf" || row.content !== DEFAULT_FOREST_TITLE) &&
              <Text as="p" variant="bodyMd" breakWord className="whitespace-pre-wrap">{row.content}</Text>}
            {row.media_url && row.media_type === "image" && <Image src={row.media_url} alt={t("activities.forest.photo")} width={360} height={270} unoptimized
              className="max-h-56 w-full rounded-md object-contain" />}
            {row.media_url && row.media_type === "audio" && <audio src={row.media_url} controls preload="none" className="w-full" aria-label={t("activities.forest.recording")} />}
            {!site && row.location && <Text as="p" variant="bodySm" tone="subdued">
              {t("activities.positionSummary", { longitude: row.location.longitude.toFixed(6), latitude: row.location.latitude.toFixed(6) })}
            </Text>}
            <time dateTime={row.created_at} className="block text-xs text-muted-foreground">{dateFormat.format(new Date(row.created_at))}</time>
            {editable && <Button variant="outline" size="sm" disabled={disabled} onClick={() => moderate(row)}>
              {t(pending === row.id ? "activities.saving" : row.status === "visible" ? "activities.hideRecord" : "activities.showRecord")}
            </Button>}
          </article>;
        })}
      </div>}
    {rows.length > pageSize && <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" disabled={disabled || !start} onClick={() => setOffset(start - pageSize)}>{t("activities.previous")}</Button>
      <Text as="span" variant="bodySm" tone="subdued">{t("activities.recordCount", { count: rows.length })}</Text>
      <Button variant="outline" size="sm" disabled={disabled || start + pageSize >= rows.length} onClick={() => setOffset(start + pageSize)}>{t("activities.next")}</Button>
    </div>}
  </section>;
}
