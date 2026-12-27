import "server-only";
import { db } from "@/lib/db";
import { isRecord } from "@/lib/content-model/input";
import { finiteNumber, MiniappError, requireUuid } from "@/lib/miniapp/request";
import { isVpsPose, parseFocalCandidate } from "@/packages/ar-data/vps";
import { callVpsWorker } from "./maps.server";
import { versionObjectUrl } from "./storage.server";

function dimension(params: URLSearchParams, field: string) {
  const value = finiteNumber(params.get(field), 64, 1280, field);
  if (!Number.isInteger(value)) throw new MiniappError("Invalid " + field);
  return value;
}

/** Read exactly one tightly packed gray8 frame, bounding even chunked requests. */
export async function readGrayFrame(request: Request, length: number) {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) !== length) throw new MiniappError("帧尺寸与数据长度不符");
  const reader = request.body?.getReader();
  if (!reader) throw new MiniappError("缺少相机帧");
  const frame = new Uint8Array(length);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > length) {
        await reader.cancel();
        throw new MiniappError("相机帧超出尺寸", 413);
      }
      frame.set(value, offset);
      offset += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== length) throw new MiniappError("相机帧长度不足");
  return frame;
}

/** The mini program stops waiting after 20 seconds. */
const WORKER_TIMEOUT_MS = 18_000;

async function workerError(response: Response) {
  if (response.status === 429) return new MiniappError("此刻定位的人较多，正在排队…", 429);
  if (response.status === 422) return new MiniappError("这个场景的定位地图需要创作者重新上传", 422);
  const body: unknown = await response.json().catch(() => null);
  const loading = response.status === 503 && isRecord(body) && body.detail === "Map is loading";
  return new MiniappError(loading ? "正在载入场景地图…" : "定位服务暂不可用，正在重试…", 503);
}

export async function locateScene(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/octet-stream")
    throw new MiniappError("请上传 gray8 相机帧", 415);
  const params = new URL(request.url).searchParams;
  const scene = requireUuid(params.get("scene_id"), "scene_id");
  const org = requireUuid(params.get("organization_id"), "organization_id");
  const version = requireUuid(params.get("version_id"), "version_id");
  const frameId = params.get("frame_id");
  if (!frameId || !/^[\w.-]{1,100}$/.test(frameId)) throw new MiniappError("Invalid frame_id");
  const width = dimension(params, "width"),
    height = dimension(params, "height");
  const query = new URLSearchParams({ width: String(width), height: String(height), frame_id: frameId });
  for (const key of ["fx", "fy", "cx", "cy"]) {
    const raw = params.get(key);
    if (!raw?.trim()) throw new MiniappError("Missing " + key);
    const value = finiteNumber(raw, key === "fx" || key === "fy" ? 1e-6 : -1e6, 1e6, key);
    query.set(key, String(value));
  }
  // A phone that already shows the scene only corrects drift. The worker serves newcomers first.
  if (params.get("refresh") === "1") query.set("refresh", "true");
  // Derive the object keys from this active scene; the caller cannot nominate a map to inspect.
  const row = await db
    .selectFrom("scene as s")
    .innerJoin("organization as o", "o.id", "s.organization_id")
    .innerJoin("vps_map_version as v", "v.id", "s.vps_map_version_id")
    .select(["v.id", "v.storage_prefix"])
    .where("s.id", "=", scene)
    .where("s.organization_id", "=", org)
    .where("s.state", "=", "active")
    .where("o.archived_at", "is", null)
    .where("v.ready_at", "is not", null)
    .executeTakeFirst();
  if (!row) throw new MiniappError("场景不存在或没有定位地图", 404);
  if (row.id !== version) throw new MiniappError("场景地图已更换，请重新进入", 409);
  const frame = await readGrayFrame(request, width * height);
  const index = await versionObjectUrl(row.storage_prefix, "index.bin");
  const response = await callVpsWorker(
    "localize",
    "/maps/" + row.id + "/localize?" + query.toString(),
    {
      method: "POST",
      body: frame,
      headers: { "Content-Type": "application/octet-stream", "X-VPS-Index-Url": index },
      signal: request.signal,
    },
    WORKER_TIMEOUT_MS,
  );
  if (!response.ok) throw await workerError(response);
  const result: unknown = await response.json();
  if (!isRecord(result) || typeof result.ok !== "boolean" || result.frame_id !== frameId || result.map_id !== row.id)
    throw new MiniappError("无效的定位结果", 502);
  const base = { ok: result.ok, frame_id: frameId, version_id: row.id };
  if (!result.ok) return base;
  const pose = result.map_from_camera;
  if (!isVpsPose(pose)) throw new MiniappError("无效的定位姿态", 502);
  const candidate = parseFocalCandidate(result.focal_candidate);
  return { ...base, map_from_camera: pose, ...(candidate && { focal_candidate: candidate }) };
}
