import type { VpsCalibration, VpsMapRecord } from "@/lib/vps/contracts";
import { contentRequest } from "./content-api";

export const vpsMapsPath = (org: string) => `/api/organizations/${encodeURIComponent(org)}/vps-maps`;
const mapPath = (org: string, id: string) => `${vpsMapsPath(org)}/${encodeURIComponent(id)}`;
type Data<T> = { data: T };

interface UploadTarget {
  uploadUrl: string;
  uploadHeaders: Record<string, string>;
}

export type VpsVideoUpload = { id: string } & (UploadTarget | { parts: string[]; partBytes: number });

export interface VpsFilesUpload {
  id: string;
  index: UploadTarget;
  points: UploadTarget;
}

export const vpsApi = {
  library: async (org: string, signal?: AbortSignal) =>
    (await contentRequest<Data<VpsMapRecord[]>>(vpsMapsPath(org), { query: { view: "library" }, signal })).data,
  get: async (org: string, id: string, signal?: AbortSignal) => (await contentRequest<Data<VpsMapRecord>>(mapPath(org, id), { signal })).data,
  startVideo: async (org: string, body: { name: string; size: number; fileName: string; ceilingHeight?: number }) =>
    (await contentRequest<Data<VpsVideoUpload>>(vpsMapsPath(org), { method: "POST", body: { kind: "video", ...body } })).data,
  startFiles: async (org: string, body: { name: string; indexSize: number; pointsSize: number }) =>
    (await contentRequest<Data<VpsFilesUpload>>(vpsMapsPath(org), { method: "POST", body: { kind: "files", ...body } })).data,
  /** Has the server check the uploaded files. The map is ready when this returns. */
  complete: async (org: string, id: string) => { await contentRequest(`${mapPath(org, id)}/complete`, { method: "POST" }); },
  build: async (org: string, id: string, etags?: string[]) => (await contentRequest<Data<VpsMapRecord>>(`${mapPath(org, id)}/build`, { method: "POST", ...(etags ? { body: { etags } } : {}) })).data,
  update: async (org: string, id: string, body: { name?: string; calibration?: VpsCalibration; expectedCalibration?: VpsCalibration }) =>
    (await contentRequest<Data<VpsMapRecord>>(mapPath(org, id), { method: "PATCH", body })).data,
};

/** Storage takes the file straight from the browser. Resolves with the HTTP status, 0 when the network failed. */
export function putFile(upload: UploadTarget, file: Blob, onProgress: (share: number) => void) {
  const request = new XMLHttpRequest();
  const done = new Promise<number | "stopped">((resolve) => {
    request.open("PUT", upload.uploadUrl);
    for (const [name, value] of Object.entries(upload.uploadHeaders)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
    request.onload = () => resolve(request.status);
    request.onerror = () => resolve(0);
    request.onabort = () => resolve("stopped");
    request.send(file);
  });
  return { done, stop: () => request.abort(), etag: () => request.getResponseHeader("ETag")?.replace(/^"|"$/g, "") };
}

/** Keep at most three chunks in flight and retry a failed part without resending the movie. */
export function putVideo(target: VpsVideoUpload, file: File, onProgress: (share: number) => void) {
  if (!("parts" in target)) return { ...putFile(target, file, onProgress), etags: undefined };
  const { parts, partBytes } = target;
  const sent = parts.map(() => 0), etags: string[] = [];
  const active = new Set<() => void>();
  let next = 0, stopped = false;
  const stop = () => { stopped = true; for (const abort of active) abort(); };
  async function worker(): Promise<number | "stopped"> {
    while (!stopped && next < parts.length) {
      const i = next++;
      const data = file.slice(i * partBytes, (i + 1) * partBytes);
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await new Promise(resolve => setTimeout(resolve, attempt * 1000));
        if (stopped) return "stopped";
        const transfer = putFile({ uploadUrl: parts[i], uploadHeaders: { "Content-Type": "application/octet-stream" } }, data, share => {
          sent[i] = Math.max(sent[i], data.size * share);
          onProgress(sent.reduce((a, b) => a + b, 0) / file.size);
        });
        active.add(transfer.stop);
        const status = await transfer.done;
        active.delete(transfer.stop);
        if (status === "stopped") return status;
        if (status >= 200 && status < 300) {
          const tag = transfer.etag();
          if (!tag) { stop(); return 0; }
          etags[i] = tag;
          break;
        }
        if (attempt === 2 || (status >= 400 && status < 500 && status !== 429)) { stop(); return status; }
      }
    }
    return stopped ? "stopped" : 200;
  }
  const done = Promise.all(Array.from({ length: Math.min(3, parts.length) }, worker)).then(results =>
    results.find(status => status !== "stopped" && status !== 200) ?? (stopped ? "stopped" : 200));
  return { done, stop, etags };
}
