"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ChevronDown, FileArchive, LoaderCircle, Upload } from "lucide-react";
import { useDropzone } from "react-dropzone";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/typography";
import { parseVpsCalibration, type VpsMapSummary } from "@/lib/vps/contracts";
import { contentRequest } from "../../lib/content-api";
import { vpsMapsPath } from "./useSceneVpsMaps";

type VecText = [string, string, string];

function VectorInputs({ title, value, onChange }: { title: string; value: VecText; onChange(value: VecText): void }) {
  return <fieldset className="grid min-w-0 grid-cols-3 gap-2">
    <legend className="mb-1.5 text-sm">{title}</legend>
    {["X", "Y", "Z"].map((axis, i) => <label key={axis} className="relative min-w-0">
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs font-medium text-muted-foreground">{axis}</span>
      <Input type="number" step="any" required className="pl-7 pr-1 tabular-nums" aria-label={`${title} ${axis}`} value={value[i]} onChange={e => {
        const next: VecText = [...value]; next[i] = e.target.value; onChange(next);
      }} />
    </label>)}
  </fieldset>;
}

export function SceneVpsUpload({ organizationId, onImported, onBusy, onBack }: {
  organizationId: string; onImported(map: VpsMapSummary): void; onBusy(busy: boolean): void; onBack(): void;
}) {
  const { i18n } = useTranslation();
  const text = (zh: string, en: string) => i18n.language.startsWith("zh") ? zh : en;
  const id = useId();
  const [file, setFile] = useState<File | null>(null), [name, setName] = useState("");
  const [origin, setOrigin] = useState<VecText>(["0", "0", "0"]), [up, setUp] = useState<VecText>(["0", "1", "0"]);
  const [xAxis, setXAxis] = useState<VecText>(["1", "0", "0"]), [scale, setScale] = useState("");
  const [mapDistance, setMapDistance] = useState(""), [meters, setMeters] = useState("");
  const [error, setError] = useState(""), [stage, setStage] = useState<"upload" | "import" | null>(null);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); }, []);

  const axesPanel = useRef<HTMLDetailsElement>(null);
  const scaleInput = useRef<HTMLInputElement>(null);
  const isDefaultFrame = origin.every(n => n !== "" && Number(n) === 0)
    && up.every((n, i) => n !== "" && Number(n) === (i === 1 ? 1 : 0))
    && xAxis.every((n, i) => n !== "" && Number(n) === (i === 0 ? 1 : 0));
  const locked = !!stage || !!uploaded;
  const drop = useDropzone({
    accept: { "application/zip": [".zip"] }, maxSize: 1024 ** 3, multiple: false, disabled: locked,
    onDrop(accepted, rejected) {
      if (rejected.length || !accepted[0]?.size) {
        if (name === file?.name.replace(/\.zip$/i, "")) setName("");
        setFile(null);
        setError(text("请选择一个非空的 ZIP 文件，最大 1 GiB。", "Choose one non-empty ZIP file up to 1 GiB."));
        return;
      }
      const next = accepted[0];
      if (!name || name === file?.name.replace(/\.zip$/i, "")) setName(next.name.replace(/\.zip$/i, ""));
      setFile(next);
      setError("");
    },
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (active.current) return;
    const abort = new AbortController();
    active.current = abort;
    onBusy(true);
    setError("");
    try {
      const path = vpsMapsPath(organizationId);
      let versionId = uploaded;
      if (!versionId) {
        if (!file) {
          drop.rootRef.current?.focus();
          throw new Error(text("请先选择地图 ZIP 文件。", "Choose a map ZIP file first."));
        }
        if (!name.trim()) throw new Error(text("请输入地图名称。", "Enter a map name."));
        if (!(Number(scale) > 0)) {
          scaleInput.current?.focus();
          throw new Error(text("每地图单位的米数必须大于零。", "Meters per map unit must be greater than zero."));
        }
        const calibration = parseVpsCalibration({ origin: origin.map(Number), up: up.map(Number), xAxis: xAxis.map(Number), metersPerUnit: Number(scale) });
        if (!calibration) {
          if (axesPanel.current) axesPanel.current.open = true;
          throw new Error(text("请检查原点与坐标轴。两个方向向量必须非零且不平行。", "Check the origin and axes. The direction vectors must be nonzero and nonparallel."));
        }
        setStage("upload");
        const { data } = await contentRequest<{ data: { id: string; uploadUrl: string; uploadHeaders: Record<string, string> } }>(
          path, { method: "POST", body: { name: name.trim(), size: file.size, calibration }, signal: abort.signal });
        const response = await fetch(data.uploadUrl, { method: "PUT", body: file, headers: data.uploadHeaders, signal: abort.signal, credentials: "omit", referrerPolicy: "no-referrer" });
        if (!response.ok) throw new Error(text(`地图上传失败（HTTP ${response.status}）`, `Map upload failed (HTTP ${response.status})`));
        versionId = data.id;
        if (!abort.signal.aborted) setUploaded(versionId);
      }
      setStage("import");
      const { data } = await contentRequest<{ data: VpsMapSummary }>(`${path}/${encodeURIComponent(versionId)}/complete`, { method: "POST", signal: abort.signal });
      if (!abort.signal.aborted) onImported(data);
    } catch (cause) {
      if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      active.current = null;
      if (!abort.signal.aborted) { setStage(null); onBusy(false); }
    }
  }

  return <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
    <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
      <fieldset disabled={locked} className="grid min-w-0 gap-5">
        <div className="grid min-w-0 gap-2">
          <Label htmlFor={id+"-file"}>{text("COLMAP 地图包", "COLMAP map package")}</Label>
          <div {...drop.getRootProps({ role: "button", "aria-label": file ? text("更换地图包", "Change map package") : text("选择地图包", "Choose map package"),
            "aria-describedby": id+"-contents", "aria-disabled": locked })}
            className={`flex min-w-0 items-center gap-3 rounded-md border border-dashed p-3.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:p-4 ${drop.isDragActive ? "border-foreground bg-muted" : "border-input bg-muted/40"} ${locked ? "cursor-default" : "cursor-pointer hover:border-foreground/60 hover:bg-muted/70"}`}>
            <input {...drop.getInputProps({ id: id+"-file" })} />
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-background">
              {file ? <FileArchive className="size-5" aria-hidden="true"/> : <Upload className="size-5" aria-hidden="true"/>}
            </span>
            <span className="min-w-0 flex-1">
              <Text as="span" variant="bodySm" fontWeight="semibold" className="block truncate" title={file?.name}>{file?.name ?? text("选择或拖入 ZIP 文件", "Choose or drop a ZIP file")}</Text>
              {(!file || !locked) && <Text as="span" variant="bodyXs" tone="subdued" className="block">{file ? text("点击更换文件", "Click to replace file") : text("最大 1 GiB", "Up to 1 GiB")}</Text>}
            </span>
          </div>
          <Text id={id+"-contents"} as="p" variant="bodySm" tone="subdued">
            {text("同次建图的", "Include")} <code>database.db</code> {text("和完整的", "and the full")} <code>sparse/0/</code>{text("。", " from one reconstruction.")}<br/>
            {text("稠密预览可在数据库旁附上同坐标系的彩色", "For a dense preview, place an aligned color")} <code>dense.ply</code>{text("。", " beside the database.")}
          </Text>
        </div>
        <div className="grid gap-2">
          <Label htmlFor={id+"-name"}>{text("地图名称", "Map name")}</Label>
          <Input id={id+"-name"} required maxLength={200} value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div className="grid gap-2 border-t pt-4">
          <Label htmlFor={id+"-scale"}>{text("每地图单位的米数", "Meters per map unit")}</Label>
          <div className="relative w-full sm:max-w-52">
            <Input id={id+"-scale"} ref={scaleInput} type="number" step="any" min="0" max={1e9} required className="pr-9 tabular-nums" value={scale} onChange={e => setScale(e.target.value)} />
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">m</span>
          </div>
          <details className="group/measure">
            <summary className="flex min-h-8 w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
              <ChevronDown className="size-3.5 -rotate-90 group-open/measure:rotate-0" aria-hidden="true"/>{text("用实测距离计算比例", "Calculate scale from a measurement")}
            </summary>
            <div className="mt-2 grid gap-3 rounded-md bg-muted/50 p-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">{text("两点在地图中的距离", "Distance in map units")}<Input type="number" step="any" min="0" value={mapDistance} onChange={e => setMapDistance(e.target.value)} /></label>
              <label className="grid gap-1 text-sm">{text("两点的实测距离（米）", "Measured distance (m)")}<Input type="number" step="any" min="0" value={meters} onChange={e => setMeters(e.target.value)} /></label>
              <Button type="button" variant="outline" size="sm" className="justify-self-start" disabled={!(Number(meters)>0 && Number(mapDistance)>0)} onClick={() => setScale(String(Number(meters)/Number(mapDistance)))}>{text("应用比例", "Apply scale")}</Button>
            </div>
          </details>
        </div>
        <details ref={axesPanel} className="group/axes border-t" onInvalidCapture={() => { if (axesPanel.current) axesPanel.current.open = true; }}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-sm pt-2 text-sm focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <span className="font-medium">{text("原点与坐标轴", "Origin and axes")}</span>
            <span className="ml-auto text-xs text-muted-foreground">{isDefaultFrame ? text("默认坐标系", "Default axes") : text("自定义坐标系", "Custom axes")}</span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground group-open/axes:rotate-180" aria-hidden="true"/>
          </summary>
          <div className="grid gap-3 pt-3">
            <VectorInputs title={text("场景原点（地图坐标）", "Scene origin in map coordinates")} value={origin} onChange={setOrigin} />
            <VectorInputs title={text("向上方向", "Up direction")} value={up} onChange={setUp} />
            <VectorInputs title={text("场景 X 轴正方向", "Scene positive X direction")} value={xAxis} onChange={setXAxis} />
          </div>
        </details>
      </fieldset>
    </div>
    <div className="shrink-0 space-y-2 border-t bg-background px-5 py-3 sm:px-6">
      {error && <Text as="p" role="alert" variant="bodySm" tone="critical" className="break-words">{error}</Text>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="ghost" className="mr-auto" disabled={!!stage} onClick={onBack}>{text("返回", "Back")}</Button>
        {uploaded && !stage && error && <Button type="button" variant="outline" onClick={() => { setUploaded(null); setError(""); }}>{text("换文件", "Change file")}</Button>}
        <Button type="submit" disabled={!!stage} aria-live="polite">
          {stage && <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin"/>}
          {stage === "upload" ? text("正在上传…", "Uploading…") : stage === "import" ? text("正在建立索引…", "Indexing…") : uploaded ? text("重试导入", "Retry import") : text("导入并选择", "Import and select")}
        </Button>
      </div>
    </div>
  </form>;
}
