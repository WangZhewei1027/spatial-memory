"use client";

import { useId, useState, type FormEvent, type ReactElement } from "react";
import { CircleCheck, CircleDashed, Film, LoaderCircle, Upload } from "lucide-react";
import { useDropzone } from "react-dropzone";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Text } from "@/components/ui/typography";
import { VPS_INDEX_BYTES, VPS_POINTS_BYTES, VPS_VIDEO_BYTES, VPS_VIDEO_TYPES } from "@/lib/vps/contracts";
import { useContentFormat } from "../../content/useContentFormat";

const TYPE = new RegExp(`(${VPS_VIDEO_TYPES.map((type) => type.replace(".", "\\.")).join("|")})$`, "i");
const bare = (fileName: string) => fileName.replace(TYPE, "");

const BUILT = [["index", "index.bin", VPS_INDEX_BYTES], ["points", "points.ply", VPS_POINTS_BYTES]] as const;
type Built = Partial<Record<(typeof BUILT)[number][0], File>>;
/** The script writes both files to <map folder>/output. A dropped folder gives the map its name. */
function folderName(file: File) {
  const folders = ((file as File & { path?: string }).path || file.webkitRelativePath || "").split(/[\\/]/).filter((part) => part && part !== ".").slice(0, -1);
  if (folders.at(-1) === "output") folders.pop();
  return folders.at(-1) ?? "";
}

/**
 * Two ways to a map: a video that the cloud turns into one, or the two files of a map built on one's own computer.
 * Either way a name is all that is asked. The ceiling height gives a phone video its true size.
 */
export function VpsUploadDialog({ onUpload, onUploadFiles, children }: {
  onUpload(input: { file: File; name: string; ceilingHeight: number | null }): Promise<void>;
  onUploadFiles(input: { index: File; points: File; name: string }): Promise<void>;
  children: ReactElement;
}) {
  const { t } = useTranslation();
  const format = useContentFormat();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"video" | "files">("video");
  const [file, setFile] = useState<File | null>(null);
  const [built, setBuilt] = useState<Built>({});
  const [name, setName] = useState("");
  const [ceiling, setCeiling] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const drop = useDropzone({
    multiple: false, disabled: pending, useFsAccessApi: false,
    accept: { "video/mp4": [".mp4", ".m4v"], "video/quicktime": [".mov"], "application/octet-stream": [".360"] },
    onDrop(accepted, rejected) {
      const next = accepted[0] ?? rejected[0]?.file;
      if (!next || !TYPE.test(next.name) || !next.size || next.size > VPS_VIDEO_BYTES) {
        setError(t("vpsMaps.form.invalidFile"));
        return;
      }
      if (!name.trim() || (file && name === bare(file.name))) setName(bare(next.name).slice(0, 200));
      setFile(next);
      setError("");
    },
  });
  const phone = !!file && !/\.360$/i.test(file.name);
  const builtDrop = useDropzone({
    multiple: true, disabled: pending, useFsAccessApi: false,
    onDrop(dropped) {
      const next: Built = {};
      for (const [key, fileName, most] of BUILT) {
        const found = dropped.find((item) => item.name.toLowerCase() === fileName);
        if (found && !found.size) return setError(t("vpsMaps.files.empty", { file: fileName }));
        if (found && found.size > most) return setError(t("vpsMaps.files.tooLarge", { file: fileName, size: format.size(most, 1000) }));
        if (found) next[key] = found;
      }
      const first = next.index ?? next.points;
      if (!first) return setError(t("vpsMaps.files.invalid"));
      if (!name.trim() && folderName(first)) setName(folderName(first).slice(0, 200));
      setBuilt((current) => ({ ...current, ...next }));
      setError("");
    },
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const height = ceiling.trim() ? Number(ceiling) : null;
    if (mode === "video" && !file) { drop.rootRef.current?.focus(); return setError(t("vpsMaps.form.invalidFile")); }
    if (mode === "files" && !(built.index && built.points)) { builtDrop.rootRef.current?.focus(); return setError(t("vpsMaps.files.invalid")); }
    if (!name.trim()) return setError(t("vpsMaps.form.invalidName"));
    if (mode === "video" && height !== null && !(height >= 1.8 && height <= 30)) return setError(t("vpsMaps.form.invalidCeiling"));
    setPending(true);
    setError("");
    try {
      if (mode === "video") await onUpload({ file: file!, name: name.trim(), ceilingHeight: height });
      else await onUploadFiles({ index: built.index!, points: built.points!, name: name.trim() });
      setOpen(false); setFile(null); setBuilt({}); setName(""); setCeiling("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!pending) { setOpen(next); if (next) setError(""); } }}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent showCloseButton={!pending} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t("vpsMaps.form.title")}</DialogTitle>
            <DialogDescription>{t(mode === "video" ? "vpsMaps.form.description" : "vpsMaps.files.description")}</DialogDescription>
          </DialogHeader>
          <Tabs className="min-w-0" value={mode} onValueChange={(next) => { if (!pending) { setMode(next === "files" ? "files" : "video"); setError(""); } }}>
            <TabsList className="grid w-full grid-cols-2" aria-label={t("vpsMaps.form.source")}>
              <TabsTrigger value="video" disabled={pending} className="min-w-0"><span className="truncate">{t("vpsMaps.form.fromVideo")}</span></TabsTrigger>
              <TabsTrigger value="files" disabled={pending} className="min-w-0"><span className="truncate">{t("vpsMaps.form.fromFiles")}</span></TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="grid gap-4">
            {mode === "files" && (
              <div className="grid min-w-0 gap-2">
                <Label htmlFor={`${id}-built`}>{t("vpsMaps.files.label")}</Label>
                <div {...builtDrop.getRootProps({ role: "button", "aria-label": t("vpsMaps.files.choose"), "aria-describedby": `${id}-built-hint`, "aria-disabled": pending })}
                  className={`grid min-w-0 cursor-pointer gap-2 rounded-md border border-dashed p-3.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${builtDrop.isDragActive ? "border-foreground bg-muted" : "border-input hover:bg-muted/50"}`}>
                  <input {...builtDrop.getInputProps({ id: `${id}-built` })} />
                  {BUILT.map(([key, fileName]) => (
                    <span key={key} className="flex min-w-0 items-center gap-2">
                      {built[key] ? <CircleCheck className="size-4 shrink-0 text-success" aria-hidden /> : <CircleDashed className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                      <Text as="span" variant="bodySm" fontWeight="semibold" className="font-mono">{fileName}</Text>
                      <Text as="span" variant="bodyXs" tone="subdued" truncate className="min-w-0">{built[key] ? format.size(built[key].size, 1000) : t("vpsMaps.files.missing")}</Text>
                    </span>
                  ))}
                  <Text as="span" variant="bodyXs" tone="subdued">{t("vpsMaps.files.choose")}</Text>
                </div>
                <Text id={`${id}-built-hint`} as="p" variant="bodyXs" tone="subdued">{t("vpsMaps.files.hint", { limit: format.size(VPS_INDEX_BYTES, 1000) })}</Text>
              </div>
            )}
            {mode === "video" && <div className="grid min-w-0 gap-2">
              <Label htmlFor={`${id}-file`}>{t("vpsMaps.form.file")}</Label>
              <div {...drop.getRootProps({ role: "button", "aria-label": t(file ? "vpsMaps.form.replace" : "vpsMaps.form.choose"), "aria-describedby": `${id}-formats`, "aria-disabled": pending })}
                className={`flex min-w-0 cursor-pointer items-center gap-3 rounded-md border border-dashed p-3.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${drop.isDragActive ? "border-foreground bg-muted" : "border-input hover:bg-muted/50"}`}>
                <input {...drop.getInputProps({ id: `${id}-file` })} />
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-background">
                  {file ? <Film className="size-5" aria-hidden /> : <Upload className="size-5" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                  <Text as="span" variant="bodySm" fontWeight="semibold" className="block truncate" title={file?.name}>{file?.name ?? t("vpsMaps.form.choose")}</Text>
                  <Text as="span" variant="bodyXs" tone="subdued" className="block">{file ? `${format.size(file.size, 1000)} · ${t("vpsMaps.form.replace")}` : t("vpsMaps.form.formats")}</Text>
                </span>
              </div>
              {file && <Text id={`${id}-formats`} as="p" variant="bodyXs" tone="subdued">{t("vpsMaps.form.formats")}</Text>}
            </div>}
            <div className="grid gap-2">
              <Label htmlFor={`${id}-name`}>{t("vpsMaps.form.name")}</Label>
              <Input id={`${id}-name`} maxLength={200} value={name} disabled={pending} onChange={(event) => { setName(event.target.value); setError(""); }} />
            </div>
            {mode === "video" && <div className="grid gap-2">
              <Label htmlFor={`${id}-ceiling`}>{t("vpsMaps.form.ceiling")}{!phone && <span className="ms-1.5 font-normal text-muted-foreground">{t("vpsMaps.form.optional")}</span>}</Label>
              <Input id={`${id}-ceiling`} type="number" inputMode="decimal" min={1.8} max={30} step="0.01" className="tabular-nums sm:max-w-40" value={ceiling} disabled={pending}
                aria-describedby={`${id}-ceiling-hint`} onChange={(event) => { setCeiling(event.target.value); setError(""); }} />
              <Text id={`${id}-ceiling-hint`} as="p" variant="bodyXs" tone="subdued">{t("vpsMaps.form.ceilingHint")}</Text>
            </div>}
            {mode === "video" && <div className="rounded-md bg-muted/60 px-3 py-2.5">
              <Text as="p" variant="bodySm" fontWeight="medium">{t("vpsMaps.tips.title")}</Text>
              <ul className="mt-1 list-disc space-y-0.5 ps-4 text-sm text-muted-foreground">
                <li>{t("vpsMaps.tips.walk")}</li>
                <li>{t("vpsMaps.tips.slow")}</li>
                <li>{t("vpsMaps.tips.phone")}</li>
              </ul>
            </div>}
          </div>
          {error && <Text as="p" role="alert" variant="bodySm" tone="critical" breakWord>{error}</Text>}
          <DialogFooter>
            <Button variant="outline" type="button" disabled={pending} onClick={() => setOpen(false)}>{t("vpsMaps.form.cancel")}</Button>
            <Button type="submit" disabled={pending}>
              {pending && <LoaderCircle className="motion-safe:animate-spin" aria-hidden />}
              {t(mode === "video" ? "vpsMaps.form.start" : "vpsMaps.files.start")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
