import "server-only";
import { randomUUID } from "node:crypto";
import { db, sql } from "@/lib/db";
import { requireOrgRead, requireOrgWrite, lockOrgForWrite, type Actor } from "@/lib/content-model/access.server";
import { contentTransaction, type Executor } from "@/lib/content-model/tx.server";
import { ContentError, invalid, notFound } from "@/lib/content-model/errors";
import {
  isRecord,
  rejectUnknown,
  requireInt,
  requireString,
  type JsonRecord,
} from "@/lib/content-model/input";
import { parseVpsCalibration, type VpsMapSummary } from "./contracts";
import { signSourceUpload, versionObjectUrl } from "./storage.server";

function versionSummary(row: {
  id: string;
  map_id: string;
  revision: number;
  name: string;
  calibration: unknown;
  point_count: number | null;
}): VpsMapSummary {
  const calibration = parseVpsCalibration(row.calibration);
  if (!calibration || row.point_count === null) throw new Error("Invalid prepared VPS map metadata");
  return {
    id: row.id,
    mapId: row.map_id,
    revision: row.revision,
    name: row.name,
    calibration,
    pointCount: row.point_count,
  };
}

export async function listMaps(actor: Actor, org: string) {
  await requireOrgRead(db, actor, org);
  const rows = await db
    .selectFrom("vps_map_version")
    .selectAll()
    .where("organization_id", "=", org)
    .where("ready_at", "is not", null)
    .orderBy("name")
    .orderBy("created_at", "desc")
    .execute();
  return rows.map(versionSummary);
}

export async function startMapUpload(actor: Actor, org: string, body: JsonRecord) {
  rejectUnknown(body, ["name", "size", "calibration"]);
  const name = requireString(body.name, "name", { max: 200 });
  const size = requireInt(body.size, "size", 1, 1024 ** 3);
  const calibration = parseVpsCalibration(body.calibration);
  if (!calibration) throw invalid("标定需要有效的原点、比例以及两个不平行的坐标轴");
  const mapId = randomUUID();
  const id = randomUUID();
  const prefix = `vps/${org}/${mapId}/${id}`;
  await requireOrgWrite(db, actor, org);
  const upload = await signSourceUpload(prefix, size);
  await contentTransaction(async (trx) => {
    await lockOrgForWrite(trx, org);
    await requireOrgWrite(trx, actor, org);
    await trx
      .insertInto("vps_map_version")
      .values({
        id,
        organization_id: org,
        map_id: mapId,
        revision: 1,
        name,
        storage_prefix: prefix,
        source_bytes: size,
        calibration: JSON.stringify(calibration),
      })
      .execute();
  });
  return { id, ...upload };
}

export async function requireReadyMap(exec: Executor, org: string, id: string) {
  const row = await exec
    .selectFrom("vps_map_version")
    .selectAll()
    .where("id", "=", id)
    .where("organization_id", "=", org)
    .where("ready_at", "is not", null)
    .executeTakeFirst();
  if (!row) throw notFound("该团队没有此就绪地图版本");
  return row;
}

export async function mapPreview(actor: Actor, org: string, id: string) {
  await requireOrgWrite(db, actor, org);
  const row = await requireReadyMap(db, org, id);
  const [url, denseUrl] = await Promise.all([
    versionObjectUrl(row.storage_prefix, "points.json"),
    versionObjectUrl(row.storage_prefix, "points.ply"),
  ]);
  return { url, denseUrl };
}

/** Imports need disk space on the server. Localization can use an elastic copy of the same worker. */
export async function callVpsWorker(
  job: "import" | "localize",
  path: string,
  options: RequestInit,
  timeout: number,
) {
  const elastic = job === "localize" && process.env.VPS_LOCALIZE_URL;
  const endpoint = elastic || process.env.VPS_WORKER_URL,
    token = elastic ? process.env.VPS_LOCALIZE_TOKEN : process.env.VPS_WORKER_TOKEN;
  if (!endpoint || !token) throw new ContentError("INTERNAL", "尚未配置 VPS 定位服务", undefined, 503);
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + token);
  try {
    return await fetch(new URL(path, endpoint), {
      ...options,
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([AbortSignal.timeout(timeout), ...(options.signal ? [options.signal] : [])]),
    });
  } catch {
    throw new ContentError("INTERNAL", "VPS 服务暂不可用，请重试", undefined, 503);
  }
}

export async function completeMapUpload(actor: Actor, org: string, id: string) {
  await requireOrgWrite(db, actor, org);
  const row = await db
    .selectFrom("vps_map_version")
    .selectAll()
    .where("id", "=", id)
    .where("organization_id", "=", org)
    .executeTakeFirst();
  if (!row) throw notFound("地图不存在");
  if (row.ready_at) return versionSummary(row);
  const prefix = row.storage_prefix;
  const [sourceUrl, indexPutUrl, previewPutUrl, densePreviewPutUrl] = await Promise.all([
    versionObjectUrl(prefix, "source.zip"),
    versionObjectUrl(prefix, "index.bin", true),
    versionObjectUrl(prefix, "points.json", true),
    versionObjectUrl(prefix, "points.ply", true),
  ]);
  const response = await callVpsWorker(
    "import",
    `/maps/${id}/prepare`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceUrl, indexPutUrl, previewPutUrl, densePreviewPutUrl }),
    },
    600_000,
  );
  if (!response.ok) {
    if (response.status === 400 || response.status === 422)
      throw invalid("无法导入地图，请检查 database.db 与 sparse/0 是否配套，以及附带的 dense.ply 是否为有效的彩色点云");
    if (response.status === 429) throw new ContentError("INTERNAL", "正在处理另一张地图，请稍后重试", undefined, 429);
    throw new ContentError("INTERNAL", "地图处理尚未完成，请重试", undefined, 503);
  }
  const result: unknown = await response.json();
  if (!isRecord(result)) throw new Error("Invalid VPS preparation response");
  const pointCount = requireInt(result.pointCount, "pointCount", 1, 2147483647);
  const imageCount = requireInt(result.imageCount, "imageCount", 1, 2147483647);
  return contentTransaction(async (trx) => {
    await lockOrgForWrite(trx, org);
    await requireOrgWrite(trx, actor, org);
    await trx
      .updateTable("vps_map_version")
      .set({ point_count: pointCount, image_count: imageCount, ready_at: sql<Date>`now()` })
      .where("id", "=", id)
      .where("organization_id", "=", org)
      .where("ready_at", "is", null)
      .execute();
    return versionSummary(await requireReadyMap(trx, org, id));
  });
}
