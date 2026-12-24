import type { VpsCalibration, VpsMapRecord } from "@/lib/vps/contracts";
import { contentRequest } from "./content-api";

export const vpsMapsPath = (org: string) => `/api/organizations/${encodeURIComponent(org)}/vps-maps`;
const mapPath = (org: string, id: string) => `${vpsMapsPath(org)}/${encodeURIComponent(id)}`;
type Data<T> = { data: T };

export interface VpsVideoUpload {
  id: string;
  uploadUrl: string;
  uploadHeaders: Record<string, string>;
}

export interface VpsFilesUpload {
  id: string;
  index: Omit<VpsVideoUpload, "id">;
  points: Omit<VpsVideoUpload, "id">;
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
  build: async (org: string, id: string) => (await contentRequest<Data<VpsMapRecord>>(`${mapPath(org, id)}/build`, { method: "POST" })).data,
  update: async (org: string, id: string, body: { name?: string; calibration?: VpsCalibration; expectedCalibration?: VpsCalibration }) =>
    (await contentRequest<Data<VpsMapRecord>>(mapPath(org, id), { method: "PATCH", body })).data,
};

/** Storage takes the file straight from the browser. Resolves with the HTTP status, 0 when the network failed. */
export function putFile(upload: Omit<VpsVideoUpload, "id">, file: File, onProgress: (share: number) => void) {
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
  return { done, stop: () => request.abort() };
}
