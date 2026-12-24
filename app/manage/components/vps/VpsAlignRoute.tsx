"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Hand, LoaderCircle, LocateFixed, Maximize, Move3d, Rotate3d, Ruler, Scale3d, Undo2, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Euler, MathUtils, Quaternion } from "three";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/typography";
import {
  sameVpsCalibration, vpsCalibrationAt, vpsPlacement, VPS_IDENTITY, type VpsAdjustment, type VpsMapRecord, type VpsVec3,
} from "@/lib/vps/contracts";
import { ContentErrorState, ContentNotice } from "../../content/ContentFeedback";
import { EditorHeaderBar } from "../../content/EditorHeaderBar";
import { contentRequest, isLockConflict } from "../../lib/content-api";
import { teamCanWrite, teamHref, useTeamContext } from "../../lib/content-context";
import { vpsApi, vpsMapsPath } from "../../lib/vps-api";
import { densePreviewCount, readDenseVpsCloud } from "../../scenes/components/three-editor/dense-vps-cloud";
import { decodeVpsCloud, type VpsCloud } from "../../scenes/components/three-editor/vps-cloud";
import { ContentFeatureState } from "../ContentFeatureState";
import { TeamPageLoading } from "../TeamShell";
import { createAlignView, type AlignMeasure, type AlignTool, type AlignView } from "./align-view";

const TOOLS: { tool: AlignTool; icon: LucideIcon }[] = [
  { tool: "view", icon: Hand }, { tool: "move", icon: Move3d }, { tool: "rotate", icon: Rotate3d },
  { tool: "scale", icon: Scale3d }, { tool: "measure", icon: Ruler }, { tool: "origin", icon: LocateFixed },
];
const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
const fixed = (value: number, digits: number) => { const text = value.toFixed(digits); return Number(text) === 0 ? (0).toFixed(digits) : text; };

export function VpsAlignRoute({ mapId }: { mapId: string }) {
  const { t } = useTranslation();
  const team = useTeamContext();
  const organizationId = team.organizationId;
  const [loaded, setLoaded] = useState<{ record?: VpsMapRecord; error?: unknown; turn: number }>({ turn: 0 });
  useEffect(() => {
    if (!organizationId) return;
    const abort = new AbortController();
    vpsApi.get(organizationId, mapId, abort.signal)
      .then((record) => setLoaded((state) => ({ record, turn: state.turn })))
      .catch((error) => { if (!abort.signal.aborted) setLoaded((state) => ({ error, turn: state.turn })); });
    return () => abort.abort();
  }, [organizationId, mapId, loaded.turn]);
  if (!organizationId) return team.loading ? <TeamPageLoading label="…" /> : <ContentFeatureState state="no-organization" />;
  const back = teamHref("/manage/vps", organizationId);
  const frame = (body: ReactNode) => (
    <main className="flex h-dvh flex-col overflow-hidden bg-muted/40">
      <EditorHeaderBar name={loaded.record?.name ?? t("vpsMaps.align.loading")} backHref={back} backLabel={t("vpsMaps.title")}
        icon={<LocateFixed className="size-4 shrink-0 text-muted-foreground" aria-hidden />} />
      <div className="mx-auto w-full max-w-xl p-6">{body}</div>
    </main>
  );
  if (loaded.error) return frame(<ContentErrorState message={messageOf(loaded.error)} onRetry={() => setLoaded((state) => ({ turn: state.turn + 1 }))} />);
  if (!loaded.record) return frame(<Text as="p" role="status" variant="bodySm" tone="subdued">{t("vpsMaps.align.loading")}</Text>);
  if (loaded.record.state !== "ready") return frame(<ContentNotice title={t("vpsMaps.align.notReady")} />);
  return <VpsAlignEditor key={loaded.turn} organizationId={organizationId} initial={loaded.record} backHref={back}
    canWrite={teamCanWrite({ archivedAt: team.organization?.archived_at, orgRole: team.organization?.role, globalRole: team.currentUserRole })}
    onReload={() => setLoaded((state) => ({ turn: state.turn + 1 }))} />;
}

/** Typed while focused, the map's own value otherwise. Enter or leaving the field applies it. */
function NumberField({ label, value, digits, min, max, disabled, onCommit, className }: {
  label: string; value: number; digits: number; min?: number; max?: number; disabled?: boolean; onCommit(value: number): void; className?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const next = text === null || !text.trim() ? NaN : Number(text);
    if (Number.isFinite(next) && (min === undefined || next >= min) && (max === undefined || next <= max) && fixed(next, digits) !== fixed(value, digits)) onCommit(next);
    setText(null);
  };
  return <Input inputMode="decimal" aria-label={label} title={label} disabled={disabled} className={`h-8 px-2 tabular-nums ${className ?? ""}`}
    value={text ?? fixed(value, digits)} onChange={(event) => setText(event.target.value)} onBlur={commit}
    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { setText(null); event.currentTarget.blur(); } }} />;
}

function Triple({ title, labels, values, digits, disabled, onCommit }: {
  title: string; labels: [string, string, string]; values: [number, number, number]; digits: number; disabled: boolean; onCommit(index: number, value: number): void;
}) {
  return (
    <fieldset className="grid min-w-0 grid-cols-3 gap-2">
      <legend className="mb-1.5 text-sm font-medium">{title}</legend>
      {labels.map((label, index) => (
        <label key={label} className="grid min-w-0 gap-1">
          <span className="text-xs text-muted-foreground">{label}</span>
          <NumberField label={`${title} ${label}`} value={values[index]} digits={digits} disabled={disabled} onCommit={(value) => onCommit(index, value)} />
        </label>
      ))}
    </fieldset>
  );
}

function VpsAlignEditor({ organizationId, initial, backHref, canWrite, onReload }: {
  organizationId: string; initial: VpsMapRecord; backHref: string; canWrite: boolean; onReload(): void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [record, setRecord] = useState(initial);
  const saved = useMemo(() => vpsPlacement(record.calibration), [record.calibration]);
  const [placement, setPlacement] = useState<VpsAdjustment>(saved);
  const [name, setName] = useState(initial.name);
  const [tool, setTool] = useState<AlignTool>(canWrite ? "move" : "view");
  const [measure, setMeasure] = useState<AlignMeasure>({ points: [], meters: null });
  const [real, setReal] = useState("");
  const [cloud, setCloud] = useState<{ cloud?: VpsCloud; error?: string; turn: number }>({ turn: 0 });
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{ message: string; conflict: boolean } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<AlignView | null>(null);
  const first = useRef(placement);

  useEffect(() => {
    if (!canWrite) return;
    const abort = new AbortController();
    (async () => {
      const read = async (url: string) => {
        const response = await fetch(url, { signal: abort.signal, credentials: "omit", referrerPolicy: "no-referrer" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response;
      };
      const { data } = await contentRequest<{ data: { url: string; denseUrl?: string } }>(`${vpsMapsPath(organizationId)}/${encodeURIComponent(initial.id)}/preview`, { signal: abort.signal });
      const manifest: unknown = await (await read(data.url)).json();
      const count = densePreviewCount(manifest);
      if (count !== null && !data.denseUrl) throw new Error("VPS_POINT_CLOUD_INVALID");
      // The points stay in the map's own coordinates. The placement on top of them is what gets edited.
      const points = count === null ? decodeVpsCloud(manifest, VPS_IDENTITY) : await readDenseVpsCloud(await read(data.denseUrl!), count, VPS_IDENTITY);
      if (!abort.signal.aborted) setCloud((state) => ({ cloud: points, turn: state.turn }));
    })().catch((error) => { if (!abort.signal.aborted) setCloud((state) => ({ error: messageOf(error), turn: state.turn })); });
    return () => abort.abort();
  }, [canWrite, organizationId, initial.id, cloud.turn]);

  useEffect(() => {
    if (!cloud.cloud || !host.current) return;
    const created = createAlignView(host.current, cloud.cloud, first.current, {
      onPlacement: (next) => { first.current = next; setPlacement(next); },
      onMeasure: setMeasure,
      onOrigin: () => setTool("move"),
    });
    view.current = created;
    return () => { view.current = null; created.dispose(); };
  }, [cloud.cloud]);
  useEffect(() => { view.current?.setTool(tool); }, [tool, cloud.cloud]);

  const calibration = vpsCalibrationAt(placement);
  const moved = !calibration || !sameVpsCalibration(calibration, record.calibration);
  const renamed = name.trim() !== record.name && !!name.trim();
  const dirty = canWrite && (moved || renamed);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const place = useCallback((next: VpsAdjustment) => { first.current = next; setPlacement(next); view.current?.setPlacement(next); }, []);
  const angles = useMemo(() => {
    const euler = new Euler().setFromQuaternion(new Quaternion().fromArray(placement.quaternion), "YXZ");
    return [euler.y, euler.x, euler.z].map(MathUtils.radToDeg) as [number, number, number];
  }, [placement.quaternion]);
  const apply = (next: VpsAdjustment | undefined, fallback: VpsAdjustment) => { const value = next ?? fallback; first.current = value; setPlacement(value); };
  const moveTo = (index: number, value: number) => {
    const position = placement.position.map((item, i) => (i === index ? value : item)) as VpsVec3;
    apply(view.current?.moveTo(position), { ...placement, position });
  };
  const turnTo = (index: number, value: number) => {
    const [yaw, pitch, roll] = angles.map((item, i) => MathUtils.degToRad(i === index ? value : item));
    const quaternion = new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, "YXZ")).toArray() as VpsAdjustment["quaternion"];
    apply(view.current?.turnTo(quaternion), { ...placement, quaternion });
  };
  const scaleTo = (scale: number) => apply(view.current?.scaleTo(scale), { ...placement, position: placement.position.map((item) => item * scale / placement.scale) as VpsVec3, scale });

  const save = async () => {
    if (saving || !dirty) return;
    if (!calibration) return setFailure({ message: t("vpsMaps.align.invalid"), conflict: false });
    setSaving(true); setFailure(null);
    try {
      const next = await vpsApi.update(organizationId, record.id, {
        ...(renamed ? { name: name.trim() } : {}),
        ...(moved ? { calibration, expectedCalibration: record.calibration } : {}),
      });
      setRecord(next); setName(next.name);
      place(vpsPlacement(next.calibration));
      toast.success(t("vpsMaps.align.saved"));
    } catch (error) {
      setFailure({ message: messageOf(error), conflict: isLockConflict(error) });
    } finally {
      setSaving(false);
    }
  };
  const change = (placement.scale / saved.scale - 1) * 100;
  const realMeters = Number(real);
  const source = record.build?.result?.scaleSource;

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-muted/40">
      <EditorHeaderBar name={record.name} backHref={backHref} backLabel={t("vpsMaps.title")}
        icon={<LocateFixed className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
        status={dirty && <Badge variant="outline" className="shrink-0 max-sm:hidden">{t("vpsMaps.align.unsaved")}</Badge>}
        actions={canWrite && <>
          <Button variant="ghost" size="sm" disabled={!dirty || saving} onClick={() => { place(saved); setName(record.name); setFailure(null); view.current?.clearMeasure(); }}>
            <Undo2 aria-hidden /><span className="max-sm:sr-only">{t("vpsMaps.align.reset")}</span></Button>
          <Button size="sm" disabled={!dirty || saving} onClick={save}>
            {saving && <LoaderCircle className="motion-safe:animate-spin" aria-hidden />}{t(saving ? "vpsMaps.align.saving" : "vpsMaps.align.save")}</Button>
        </>} />
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-[var(--navigation-gutter)] lg:flex-row">
        <section aria-label={record.name} className="relative min-h-64 flex-1 overflow-hidden rounded-lg border bg-background">
          <div ref={host} className="absolute inset-0" />
          {canWrite && cloud.cloud && (
            <div role="toolbar" aria-label={t("vpsMaps.align.tools")} className="absolute left-2 top-2 flex max-w-[calc(100%-1rem)] flex-wrap gap-1 rounded-lg border bg-background/95 p-1 shadow-sm">
              {TOOLS.map(({ tool: item, icon: Icon }) => (
                <Button key={item} type="button" size="sm" variant={tool === item ? "secondary" : "ghost"} aria-pressed={tool === item} className="h-8 px-2" onClick={() => setTool(item)}>
                  <Icon aria-hidden /><span className="max-sm:sr-only">{t(`vpsMaps.align.tool.${item}`)}</span>
                </Button>
              ))}
              <span className="mx-0.5 my-1 border-l" aria-hidden />
              <Button type="button" size="sm" variant="ghost" className="h-8 px-2" title={t("vpsMaps.align.fit")} aria-label={t("vpsMaps.align.fit")} onClick={() => view.current?.lookAtMap()}><Maximize aria-hidden /></Button>
            </div>
          )}
          {canWrite && cloud.cloud && (
            <div className="pointer-events-none absolute inset-x-2 bottom-2 space-y-1">
              <Text as="p" role="status" variant="bodySm" className="w-fit max-w-full rounded-md border bg-background/95 px-2.5 py-1.5 shadow-sm">{t(`vpsMaps.align.hint.${tool}`)}</Text>
              <Text as="p" variant="bodyXs" tone="subdued" className="w-fit max-w-full rounded-md bg-background/80 px-2 py-1">{t("vpsMaps.align.legend")}</Text>
            </div>
          )}
          {!cloud.cloud && (
            <div className="absolute inset-0 flex items-center justify-center p-6">
              {!canWrite ? <Text as="p" variant="bodySm" tone="subdued" alignment="center">{t("vpsMaps.align.viewerOnly")}</Text>
                : cloud.error ? <div className="space-y-2 text-center"><Text as="p" role="alert" variant="bodySm" tone="critical">{t("vpsMaps.align.cloudFailed")}</Text>
                    <Button size="sm" variant="outline" onClick={() => setCloud((state) => ({ turn: state.turn + 1 }))}>{t("vpsMaps.align.retry")}</Button></div>
                : <Text as="p" role="status" variant="bodySm" tone="subdued" className="inline-flex items-center gap-2"><LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden />{t("vpsMaps.align.loadingCloud")}</Text>}
            </div>
          )}
        </section>
        <aside className="flex w-full shrink-0 flex-col gap-5 overflow-y-auto rounded-lg border bg-background p-4 max-lg:max-h-[46dvh] lg:w-80">
          {failure && <ContentNotice tone="critical" title={failure.conflict ? t("vpsMaps.align.conflict") : failure.message}
            description={failure.conflict ? t("vpsMaps.align.conflictHint") : undefined}
            action={failure.conflict ? <Button size="sm" variant="outline" onClick={onReload}>{t("vpsMaps.align.reload")}</Button> : undefined} />}
          {record.sceneCount > 0 && moved && <ContentNotice tone="warning" title={t("vpsMaps.align.scenes", { count: record.sceneCount })} />}
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-name`}>{t("vpsMaps.align.name")}</Label>
            <Input id={`${id}-name`} maxLength={200} value={name} disabled={!canWrite || saving} onChange={(event) => setName(event.target.value)} />
          </div>
          <Triple title={t("vpsMaps.align.position")} labels={["X", "Y", "Z"]} values={placement.position} digits={3} disabled={!canWrite || saving} onCommit={moveTo} />
          <Triple title={t("vpsMaps.align.rotation")} labels={[t("vpsMaps.align.yaw"), t("vpsMaps.align.pitch"), t("vpsMaps.align.roll")]} values={angles} digits={1} disabled={!canWrite || saving} onCommit={turnTo} />
          <div className="grid gap-1.5">
            <Text as="h2" variant="bodySm" fontWeight="medium">{t("vpsMaps.align.scaleTitle")}</Text>
            <label className="grid gap-1">
              <span className="text-xs text-muted-foreground">{t("vpsMaps.align.metersPerUnit")}</span>
              <NumberField label={t("vpsMaps.align.metersPerUnit")} value={placement.scale} digits={4} min={0.0001} max={10000} disabled={!canWrite || saving} onCommit={scaleTo} className="max-w-32" />
            </label>
            {Math.abs(change) >= 0.05 && <Text as="p" variant="bodyXs" tone="warning" className="tabular-nums">
              {t("vpsMaps.align.scaleChange", { direction: t(change > 0 ? "vpsMaps.align.larger" : "vpsMaps.align.smaller"), percent: Math.abs(change).toFixed(1) })}</Text>}
            <Text as="p" variant="bodyXs" tone="subdued">{t("vpsMaps.align.scaleNote")}</Text>
            {source && <Text as="p" variant="bodyXs" tone={source === "camera_height" ? "warning" : "subdued"}>{t(`vpsMaps.align.source.${source}`, { defaultValue: "" })}</Text>}
          </div>
          {canWrite && (
            <div className="grid gap-2 border-t pt-4">
              <Text as="h2" variant="bodySm" fontWeight="medium">{t("vpsMaps.align.measureTitle")}</Text>
              {measure.meters === null
                ? <Text as="p" variant="bodySm" tone="subdued">{t(measure.points.length ? "vpsMaps.align.measureFirst" : "vpsMaps.align.measureNone")}</Text>
                : <>
                  <Text as="p" variant="bodySm" className="tabular-nums">{t("vpsMaps.align.measured", { meters: measure.meters.toFixed(3) })}</Text>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="grid gap-1">
                      <span className="text-xs text-muted-foreground">{t("vpsMaps.align.real")}</span>
                      <Input inputMode="decimal" className="h-8 w-28 px-2 tabular-nums" value={real} disabled={saving} onChange={(event) => setReal(event.target.value)} />
                    </label>
                    <Button size="sm" variant="outline" disabled={saving || !(realMeters > 0) || !(measure.meters > 0)}
                      onClick={() => { scaleTo(placement.scale * realMeters / measure.meters!); setReal(""); }}>{t("vpsMaps.align.applyScale")}</Button>
                  </div>
                  <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => { view.current?.clearMeasure(); setTool("measure"); }}>{t("vpsMaps.align.clearMeasure")}</Button>
                </>}
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
