"use client";

import Image from "next/image";
import { useState } from "react";
import { AlertTriangle, CircleCheck, LoaderCircle, LocateFixed, OctagonAlert, Upload, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import type { VpsMapRecord, VpsMapState } from "@/lib/vps/contracts";
import { cn } from "@/lib/utils";
import { LibraryCard } from "../../content/LibraryCard";
import { useContentFormat } from "../../content/useContentFormat";
import type { VpsUploadState } from "./useVpsMapLibrary";

const STATE: Record<VpsMapState, { icon: LucideIcon; tone: string }> = {
  uploading: { icon: Upload, tone: "border-border bg-background text-foreground" },
  building: { icon: LoaderCircle, tone: "border-border bg-background text-foreground" },
  ready: { icon: CircleCheck, tone: "border-success/30 bg-success/10 text-success" },
  failed: { icon: OctagonAlert, tone: "border-destructive/30 bg-destructive/10 text-destructive" },
};

function StateBadge({ state }: { state: VpsMapState }) {
  const { t } = useTranslation();
  const { icon: Icon, tone } = STATE[state];
  return (
    <span className={cn(badgeVariants({ variant: "outline" }), "gap-1 whitespace-nowrap px-1.5 py-0 font-medium", tone)}>
      <Icon className={cn("size-3 shrink-0", state === "building" && "motion-safe:animate-spin")} aria-hidden />
      {t(`vpsMaps.state.${state}`)}
    </span>
  );
}

function Bar({ share, label }: { share: number; label: string }) {
  const percent = Math.round(Math.min(Math.max(share, 0), 1) * 100);
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${percent}%` }} />
    </div>
  );
}

/** A video on its way to becoming a map: how far it is, or why it stopped. */
export function VpsJobRow({ map, upload, now, canWrite, onRebuild, onCancel, onHide }: {
  map: VpsMapRecord; upload?: VpsUploadState; now: number; canWrite: boolean;
  onRebuild(): Promise<void>; onCancel(): void; onHide(): void;
}) {
  const { t } = useTranslation();
  const format = useContentFormat();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const build = map.build;
  const minutes = build?.startedAt ? Math.floor(Math.max(0, now - Date.parse(build.startedAt)) / 60_000) : null;
  const failure = build?.issues.find((issue) => issue.level === "fail");
  const rebuild = async () => {
    setPending(true); setError("");
    try { await onRebuild(); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setPending(false); }
  };
  // Only a video can be built again. Finished files that did not pass are uploaded anew.
  const again = canWrite && map.source === "video" && <Button size="sm" variant="outline" disabled={pending} onClick={rebuild}>{t("vpsMaps.retry")}</Button>;
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-lg border bg-background px-3 py-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <Text as="h3" variant="bodySm" fontWeight="medium" truncate title={map.name} className="min-w-0 flex-1">{map.name}</Text>
        <StateBadge state={map.state} />
      </div>
      <Text as="p" variant="bodyXs" tone="subdued" truncate title={map.sourceName ?? undefined}>
        {[map.sourceName, format.size(map.sourceBytes, map.source === "colmap-zip" ? 1024 : 1000), format.dateTime(map.createdAt)].filter(Boolean).join(" · ")}
      </Text>
      {map.state === "uploading" && (upload ? (
        upload.error ? (
          <div className="flex flex-wrap items-center gap-2">
            <Text as="p" role="alert" variant="bodySm" tone="critical" breakWord className="min-w-0 flex-1">{upload.percent === 100 && map.source === "video" ? t("vpsMaps.buildFailed", { message: upload.error }) : upload.error}</Text>
            {upload.percent === 100 && again}
            <Button size="sm" variant="ghost" onClick={onHide}>{t("vpsMaps.dismiss")}</Button>
          </div>
        ) : (
          <>
            <Bar share={upload.percent / 100} label={t("vpsMaps.state.uploading")} />
            <div className="flex flex-wrap items-center gap-2">
              <Text as="p" variant="bodyXs" tone="subdued" className="min-w-0 flex-1">{upload.checking ? t("vpsMaps.files.checking") : `${t("vpsMaps.uploaded", { percent: upload.percent })} · ${t("vpsMaps.keepOpen")}`}</Text>
              {!upload.checking && <Button size="sm" variant="ghost" onClick={onCancel}>{t("vpsMaps.cancelUpload")}</Button>}
            </div>
          </>
        )
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Text as="p" variant="bodySm" tone="subdued" className="min-w-0 flex-1">{t(map.source === "video" ? "vpsMaps.uploadInterrupted" : "vpsMaps.files.interrupted")}</Text>
          {again}
          <Button size="sm" variant="ghost" onClick={onHide}>{t("vpsMaps.hide")}</Button>
        </div>
      ))}
      {map.state === "building" && build && (
        <>
          <Bar share={build.progress} label={t("vpsMaps.state.building")} />
          <div className="flex flex-wrap items-center gap-2">
            <Text as="p" variant="bodyXs" tone="subdued" className="min-w-0 flex-1 tabular-nums">
              {[t(`vpsMaps.stage.${build.stage}`, { defaultValue: build.stage }), t("vpsMaps.step", { step: build.step, steps: build.steps }),
                minutes === null ? null : t("vpsMaps.elapsed", { time: minutes ? t("vpsMaps.minutes", { n: minutes }) : t("vpsMaps.lessThanMinute") })].filter(Boolean).join(" · ")}
            </Text>
            {build.stalled && <Text as="span" variant="bodyXs" tone="warning" className="inline-flex items-center gap-1"><AlertTriangle className="size-3.5" aria-hidden />{t("vpsMaps.stalled")}</Text>}
            {build.stalled && again}
          </div>
          {!build.stalled && <Text as="p" variant="bodyXs" tone="subdued">{t("vpsMaps.canLeave")}</Text>}
        </>
      )}
      {map.state === "failed" && (
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            <Text as="p" variant="bodySm" tone="critical" breakWord>{failure?.message ?? t("vpsMaps.failedTitle")}</Text>
            {failure?.tip && <Text as="p" variant="bodySm" tone="subdued" breakWord>{failure.tip}</Text>}
          </div>
          {again}
          <Button size="sm" variant="ghost" onClick={onHide}>{t("vpsMaps.hide")}</Button>
        </div>
      )}
      {error && <Text as="p" role="alert" variant="bodySm" tone="critical" breakWord>{error}</Text>}
    </li>
  );
}

/** A finished map opens its adjustment page. */
export function VpsMapCard({ map, href }: { map: VpsMapRecord; href: string }) {
  const { t } = useTranslation();
  const format = useContentFormat();
  const [broken, setBroken] = useState(false);
  const result = map.build?.result;
  const area = result?.areaMeters;
  return (
    <LibraryCard
      name={map.name}
      href={href}
      target="_blank"
      description={area ? t("vpsMaps.result.area", { length: area[0].toFixed(1), width: area[1].toFixed(1) }) : undefined}
      thumbnail={<span className="flex size-full items-center justify-center">
        {map.previewUrl && !broken
          ? <Image src={map.previewUrl} alt={t("vpsMaps.preview", { name: map.name })} width={384} height={288} unoptimized className="size-full object-cover" onError={() => setBroken(true)} />
          : <LocateFixed className="size-8 text-muted-foreground" aria-hidden />}
      </span>}
      metadata={<>
        <span className="whitespace-nowrap tabular-nums">{t("vpsMaps.points", { count: map.pointCount ?? 0 })}</span>
        <time dateTime={map.readyAt ?? map.createdAt} className="whitespace-nowrap tabular-nums">{format.date(map.readyAt ?? map.createdAt)}</time>
      </>}
      badges={(map.sceneCount > 0 || result?.scaleSource === "camera_height") && <span className="flex flex-wrap gap-1">
        {map.sceneCount > 0 && <span className={cn(badgeVariants({ variant: "outline" }), "whitespace-nowrap border-transparent bg-muted px-1.5 py-0 font-medium text-muted-foreground")}>{t("vpsMaps.scenes", { count: map.sceneCount })}</span>}
        {result?.scaleSource === "camera_height" && <span title={t("vpsMaps.scale.camera_height")} className={cn(badgeVariants({ variant: "outline" }), "gap-1 whitespace-nowrap border-warning/30 bg-warning/10 px-1.5 py-0 font-medium text-warning")}>
          <AlertTriangle className="size-3 shrink-0" aria-hidden />{t("vpsMaps.estimated")}</span>}
      </span>}
    />
  );
}
