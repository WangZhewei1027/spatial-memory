"use client";
import { ChevronDown, ExternalLink, ScanLine, X } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/typography";
import { teamHref } from "../../lib/content-context";
import type { useSceneVpsMaps } from "./useSceneVpsMaps";

/** A scene only chooses its map. Maps are uploaded, built and adjusted on their own page. */
export function SceneVpsMapControl({ maps, organizationId, selectedId, readOnly, open, onOpen, onSelect }: {
  maps: ReturnType<typeof useSceneVpsMaps>; organizationId: string; selectedId: string | null; readOnly: boolean;
  open: boolean; onOpen(value: boolean): void; onSelect(value: string | null): void;
}) {
  const { i18n } = useTranslation();
  const text = (zh: string, en: string) => i18n.language.startsWith("zh") ? zh : en;
  const id = useId();
  const title = text("VPS 地图", "VPS map");
  const nameCounts = new Map<string, number>();
  for (const map of maps.catalog ?? []) nameCounts.set(map.name, (nameCounts.get(map.name) ?? 0) + 1);
  return <Dialog open={open} onOpenChange={onOpen}>
    <DialogTrigger asChild><Button type="button" size="sm" variant={selectedId ? "secondary" : "ghost"} className="h-7 px-2" title={title} aria-label={title}>
      <ScanLine aria-hidden="true"/><span className="hidden sm:inline">{title}</span></Button></DialogTrigger>
    <DialogContent showCloseButton={false} className="scene-workspace-theme flex max-h-[calc(100dvh-2rem)] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-[34rem]">
      <DialogHeader className="shrink-0 gap-1 border-b px-5 py-4 pr-16 text-left sm:px-6 sm:pr-16">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{text("保存场景后，扫码将使用所选地图定位。新地图在「定位地图」页上传。", "Save the scene to localize with the selected map. New maps are uploaded on the VPS maps page.")}</DialogDescription>
      </DialogHeader>
      <DialogClose asChild><Button type="button" size="icon" variant="ghost" className="absolute right-3 top-3" aria-label={text("关闭", "Close")}><X aria-hidden="true"/></Button></DialogClose>
      <>
          <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
            <div className="space-y-2">
              <Label htmlFor={id}>{text("场景绑定的地图", "Map for this scene")}</Label>
              <div className="relative">
                <select id={id} className="h-10 w-full appearance-none truncate rounded-md border border-input bg-background px-3 pr-10 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-muted-foreground"
                  value={selectedId ?? ""} disabled={readOnly || !maps.catalog} onChange={e => onSelect(e.target.value || null)}>
                  <option value="">{text("不绑定地图", "No map")}</option>
                  {selectedId && !maps.selected && <option value={selectedId}>{selectedId}</option>}
                  {maps.catalog?.map(map => <option key={map.id} value={map.id}>{map.name}{(nameCounts.get(map.name) ?? 0) > 1 && ` · ${map.id.slice(0, 8)}`}</option>)}
                </select>
                <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-3 size-4 text-muted-foreground"/>
              </div>
            </div>
            {!maps.catalog && !maps.error && <Text as="p" role="status" variant="bodySm" tone="subdued">{text("正在读取地图…", "Loading maps…")}</Text>}
            {maps.selected && <dl className="grid grid-cols-2 gap-x-3 rounded-md bg-muted/60 px-4 py-3">
              <div><dt className="text-xs text-muted-foreground">{text("定位点", "Localization points")}</dt>
                <dd className="mt-1 text-base font-semibold tabular-nums">{maps.selected.pointCount.toLocaleString(i18n.language)}</dd></div>
              {maps.cloud && <div className="border-l pl-4"><dt className="text-xs text-muted-foreground">{maps.cloud.kind === "dense" ? text("稠密预览点", "Dense preview points") : text("稀疏预览点", "Sparse preview points")}</dt>
                <dd className="mt-1 text-base font-semibold tabular-nums">{(maps.cloud.positions.length / 3).toLocaleString(i18n.language)}</dd></div>}
            </dl>}
            {maps.selected && !maps.cloud && !readOnly && !maps.error && <Text as="p" role="status" variant="bodySm" tone="subdued">{text("正在读取预览…", "Loading preview…")}</Text>}
            {maps.error && <div className="space-y-2"><Text as="p" role="alert" variant="bodySm" tone="critical">{maps.error === "VPS_POINT_CLOUD_INVALID" ? text("点云预览文件无效。", "The point-cloud preview is invalid.") : maps.error === "VPS_MAP_UNAVAILABLE" ? text("已绑定的地图不可用，请重新选择。", "The bound map is unavailable. Select a map again.") : maps.error}</Text>
              <Button size="sm" variant="outline" onClick={maps.retry}>{text("重新加载", "Reload")}</Button></div>}
          </div>
          <div className="flex shrink-0 items-center justify-between gap-3 border-t px-5 py-3 sm:px-6">
            <Button asChild variant="outline"><Link href={teamHref("/manage/vps", organizationId)} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true"/>{text("管理定位地图", "Manage VPS maps")}</Link></Button>
            <DialogClose asChild><Button className="ml-auto" type="button">{text("完成", "Done")}</Button></DialogClose>
          </div>
        </>
    </DialogContent>
  </Dialog>;
}
