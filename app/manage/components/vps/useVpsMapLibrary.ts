"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { VpsMapRecord } from "@/lib/vps/contracts";
import { subscribeContentChanges } from "../../lib/content-events";
import { putFile, putVideo, vpsApi } from "../../lib/vps-api";

export interface VpsUploadState {
  percent: number;
  error: string | null;
  /** Everything is in storage and the server is looking at it. */
  checking?: boolean;
}
const HIDDEN_KEY = "vps-maps-hidden";
const readHidden = () => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string").slice(-200) : [];
  } catch {
    return [];
  }
};
const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** The team's maps, followed while any of them is being built, and the uploads this page is sending. */
export function useVpsMapLibrary(organizationId: string) {
  const { t } = useTranslation();
  const [maps, setMaps] = useState<VpsMapRecord[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [uploads, setUploads] = useState<Record<string, VpsUploadState>>({});
  const [hidden, setHidden] = useState<string[]>([]);
  const [now, setNow] = useState(0);
  const latest = useRef(0);
  const receipts = useRef(new Map<string, string[]>());
  const sending = useRef(new Map<string, () => void>());

  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const data = await vpsApi.library(organizationId);
      if (turn !== latest.current) return;
      setMaps(data);
      setError(null);
      setNow(Date.now());
    } catch (cause) {
      if (turn === latest.current) setError(cause);
    }
  }, [organizationId]);

  useEffect(() => {
    setHidden(readHidden());
    void reload();
    return subscribeContentChanges(() => void reload());
  }, [reload]);

  const building = !!maps?.some((map) => map.state === "building");
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(() => { if (!document.hidden) void reload(); }, 5000);
    return () => clearInterval(timer);
  }, [building, reload]);

  const active = Object.values(uploads).some((upload) => !upload.error);
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
  useEffect(() => {
    const requests = sending.current;
    return () => { for (const stop of requests.values()) stop(); };
  }, []);

  const hide = useCallback((id: string) => {
    setHidden((ids) => {
      const next = [...ids.filter((item) => item !== id), id].slice(-200);
      try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)); } catch { /* private browsing */ }
      return next;
    });
    setUploads(({ [id]: _, ...rest }) => rest);
  }, []);

  /** Resolves once the upload has begun: from then on the list shows how far it is. */
  const upload = useCallback(async (input: { file: File; name: string; ceilingHeight: number | null }) => {
    const { file, name, ceilingHeight } = input;
    const target = await vpsApi.startVideo(organizationId, { name, size: file.size, fileName: file.name, ...(ceilingHeight === null ? {} : { ceilingHeight }) });
    const set = (state: VpsUploadState) => setUploads((all) => ({ ...all, [target.id]: state }));
    set({ percent: 0, error: null });
    const transfer = putVideo(target, file, (share) => set({ percent: Math.min(99, Math.floor(share * 100)), error: null }));
    sending.current.set(target.id, transfer.stop);
    void transfer.done.then(async (status) => {
      sending.current.delete(target.id);
      if (status === "stopped") return;
      if (status < 200 || status >= 300) return set({ percent: 0, error: status ? t("vpsMaps.form.uploadFailed", { status }) : t("vpsMaps.form.networkFailed") });
      try {
        if (transfer.etags) receipts.current.set(target.id, transfer.etags);
        await vpsApi.build(organizationId, target.id, transfer.etags);
        receipts.current.delete(target.id);
        setUploads(({ [target.id]: _, ...rest }) => rest);
      } catch (cause) {
        set({ percent: 100, error: messageOf(cause) });
      }
      void reload();
    });
    void reload();
  }, [organizationId, reload, t]);

  /** A map built on this computer: both files go to storage, then the server checks them and the map is ready. */
  const uploadFiles = useCallback(async (input: { index: File; points: File; name: string }) => {
    const { index, points, name } = input;
    const target = await vpsApi.startFiles(organizationId, { name, indexSize: index.size, pointsSize: points.size });
    const set = (state: VpsUploadState) => setUploads((all) => ({ ...all, [target.id]: state }));
    const total = index.size + points.size;
    const sent = [0, 0];
    const progress = (file: 0 | 1, bytes: number) => {
      sent[file] = bytes;
      set({ percent: Math.min(99, Math.floor(((sent[0] + sent[1]) / total) * 100)), error: null });
    };
    set({ percent: 0, error: null });
    const transfers = [
      putFile(target.index, index, (share) => progress(0, share * index.size)),
      putFile(target.points, points, (share) => progress(1, share * points.size)),
    ];
    sending.current.set(target.id, () => transfers.forEach((transfer) => transfer.stop()));
    void Promise.all(transfers.map((transfer) => transfer.done)).then(async (statuses) => {
      sending.current.delete(target.id);
      if (statuses.includes("stopped")) return;
      const failed = statuses.find((status) => typeof status === "number" && (status < 200 || status >= 300));
      if (failed !== undefined) return set({ percent: 0, error: failed ? t("vpsMaps.form.uploadFailed", { status: failed }) : t("vpsMaps.form.networkFailed") });
      set({ percent: 100, error: null, checking: true });
      try {
        await vpsApi.complete(organizationId, target.id);
        setUploads(({ [target.id]: _, ...rest }) => rest);
      } catch (cause) {
        set({ percent: 100, error: messageOf(cause) });
      }
      void reload();
    });
    void reload();
  }, [organizationId, reload, t]);

  const cancel = useCallback((id: string) => {
    sending.current.get(id)?.();
    sending.current.delete(id);
    hide(id);
  }, [hide]);

  /** Start the build again: after a failure, or when the job stopped reporting. */
  const rebuild = useCallback(async (id: string) => {
    await vpsApi.build(organizationId, id, receipts.current.get(id));
    receipts.current.delete(id);
    setUploads(({ [id]: _, ...rest }) => rest);
    await reload();
  }, [organizationId, reload]);

  return { maps: maps?.filter((map) => !hidden.includes(map.id)) ?? null, error, uploads, now, reload, upload, uploadFiles, cancel, rebuild, hide };
}
export type VpsMapLibrary = ReturnType<typeof useVpsMapLibrary>;
