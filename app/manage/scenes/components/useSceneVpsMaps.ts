"use client";
import { useEffect, useState } from "react";
import type { VpsMapSummary } from "@/lib/vps/contracts";
import { contentRequest } from "../../lib/content-api";
import { decodeVpsCloud, type VpsCloud } from "./three-editor/vps-cloud";
import { densePreviewCount, readDenseVpsCloud } from "./three-editor/dense-vps-cloud";

export const vpsMapsPath = (org: string) => `/api/organizations/${encodeURIComponent(org)}/vps-maps`;
const messageOf = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export function useSceneVpsMaps(organizationId: string | null, selectedId: string | null, open: boolean, canPreview: boolean) {
  const [catalog, setCatalog] = useState<VpsMapSummary[] | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [preview, setPreview] = useState<{ version: string; cloud?: VpsCloud; error?: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const enabled = open || !!selectedId;

  useEffect(() => {
    if (!enabled || !organizationId) return;
    const abort = new AbortController();
    setCatalogError("");
    contentRequest<{ data: VpsMapSummary[] }>(vpsMapsPath(organizationId), { signal: abort.signal })
      .then(({ data }) => { if (!abort.signal.aborted) setCatalog(data); })
      .catch(e => { if (!abort.signal.aborted) setCatalogError(messageOf(e)); });
    return () => abort.abort();
  }, [enabled, organizationId, revision]);

  const selected = catalog?.find(version => version.id === selectedId);
  useEffect(() => {
    if (!selected || !organizationId || !canPreview) { setPreview(null); return; }
    const abort = new AbortController();
    setPreview(null);
    const path = `${vpsMapsPath(organizationId)}/${encodeURIComponent(selected.id)}/preview`;
    (async () => {
      const { data } = await contentRequest<{ data: { url: string; denseUrl?: string } }>(path, { signal: abort.signal });
      async function readObject(url: string) {
        const response = await fetch(url, { signal: abort.signal, credentials: "omit", referrerPolicy: "no-referrer" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response;
      }
      const metadata: unknown = await (await readObject(data.url)).json();
      const count = densePreviewCount(metadata);
      if (count !== null && !data.denseUrl) throw new Error("VPS_POINT_CLOUD_INVALID");
      const cloud = count === null ? decodeVpsCloud(metadata, selected.calibration)
        : await readDenseVpsCloud(await readObject(data.denseUrl!), count, selected.calibration);
      if (!abort.signal.aborted) setPreview({ version: selected.id, cloud });
    })().catch(e => { if (!abort.signal.aborted) setPreview({ version: selected.id, error: messageOf(e) }); });
    return () => abort.abort();
  }, [selected, organizationId, canPreview, revision]);
  const current = selectedId && preview?.version === selectedId ? preview : null;
  return {
    catalog, selected, cloud: current?.cloud ?? null, error: catalogError || current?.error || (catalog && selectedId && !selected ? "VPS_MAP_UNAVAILABLE" : ""),
    retry: () => setRevision(n => n + 1),
    imported: (item: VpsMapSummary) => setCatalog(items => [item, ...(items ?? []).filter(v => v.id !== item.id)]),
  };
}
