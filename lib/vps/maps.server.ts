import "server-only";
import { randomUUID } from "node:crypto";
import type { Selectable } from "kysely";
import { db, sql } from "@/lib/db";
import type { VpsMapVersion } from "@/lib/db/types";
import { requireOrgRead, requireOrgWrite, lockOrgForWrite, type Actor } from "@/lib/content-model/access.server";
import { contentTransaction, type Executor } from "@/lib/content-model/tx.server";
import { ContentError, invalid, notFound } from "@/lib/content-model/errors";
import {
  isRecord,
  rejectUnknown,
  requireInt,
  requireNumber,
  requireString,
  type JsonRecord,
} from "@/lib/content-model/input";
import {
  parseVpsBuildStatus,
  parseVpsCalibration,
  sameVpsCalibration,
  VPS_IDENTITY,
  VPS_INDEX_BYTES,
  VPS_POINTS_BYTES,
  VPS_VIDEO_BYTES,
  type VpsBuildStatus,
  type VpsMapRecord,
  type VpsMapSummary,
} from "./contracts";
import { checkIndexFile, checkPointsFile } from "./map-files";
import {
  completeVideoUpload, readVersionJson, readVersionRange, signSourceUpload, signVideoUpload, versionObjectSize, versionObjectUrl, writeVersionJson, type VpsObject,
} from "./storage.server";

type MapRow = Selectable<VpsMapVersion>;
/** No sign of life for this long means the job died. Its first report can take longer: the function has to start. */
const SILENT_MS = 3 * 60_000;
const START_MS = 6 * 60_000;
/** A long video takes hours, and the last address is used at the very end. */
const BUILD_URL_SECONDS = 18 * 3600;
const UPLOAD_URL_SECONDS = 12 * 3600;

function videoType(fileName: string) {
  return /\.(360|mp4|mov|m4v)$/i.exec(fileName)?.[0].toLowerCase() as ".360" | ".mp4" | ".mov" | ".m4v" | undefined;
}
const attemptOf = (started: Date | string) => new Date(started).toISOString();
const videoObject = (row: Pick<MapRow, "source_name">) => `source${videoType(row.source_name ?? "") ?? ".mp4"}` as VpsObject;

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

/** A video goes to storage as it is. The build function turns it into a map afterwards, see startMapBuild. */
async function startVideoUpload(actor: Actor, org: string, body: JsonRecord) {
  rejectUnknown(body, ["kind", "name", "size", "fileName", "ceilingHeight"]);
  const name = requireString(body.name, "name", { max: 200 });
  const size = requireInt(body.size, "size", 1, VPS_VIDEO_BYTES);
  const fileName = requireString(body.fileName, "fileName", { max: 255 });
  if (!videoType(fileName)) throw invalid("请上传 GoPro MAX 的 .360 文件，或 MP4、MOV 视频");
  // Without motion sensors a video has no size of its own. A measured room height gives it one.
  const ceiling = body.ceilingHeight == null ? null : requireNumber(body.ceilingHeight, "ceilingHeight", 1.8, 30);
  const mapId = randomUUID();
  const id = randomUUID();
  const prefix = `vps/${org}/${mapId}/${id}`;
  await requireOrgWrite(db, actor, org);
  const { uploadId, target } = await signVideoUpload(prefix, size, videoObject({ source_name: fileName }), UPLOAD_URL_SECONDS);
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
        source_kind: "video",
        video_upload_id: uploadId,
        source_name: fileName,
        build_settings: ceiling === null ? null : JSON.stringify({ "align.ceiling_height": ceiling }),
        // The build aligns the map itself: meters, Y up, floor at zero.
        calibration: JSON.stringify(VPS_IDENTITY),
      })
      .execute();
  });
  return { id, ...target };
}

/** A map built with the script on one's own computer: the two finished files, already in meters with the floor at zero. */
async function startFilesUpload(actor: Actor, org: string, body: JsonRecord) {
  rejectUnknown(body, ["kind", "name", "indexSize", "pointsSize"]);
  const name = requireString(body.name, "name", { max: 200 });
  const indexSize = requireInt(body.indexSize, "indexSize", 1, VPS_INDEX_BYTES);
  const pointsSize = requireInt(body.pointsSize, "pointsSize", 1, VPS_POINTS_BYTES);
  const mapId = randomUUID();
  const id = randomUUID();
  const prefix = `vps/${org}/${mapId}/${id}`;
  await requireOrgWrite(db, actor, org);
  const [index, points] = await Promise.all([
    signSourceUpload(prefix, indexSize, "index.bin", "application/octet-stream", UPLOAD_URL_SECONDS),
    signSourceUpload(prefix, pointsSize, "points.ply", "application/octet-stream", UPLOAD_URL_SECONDS),
  ]);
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
        source_bytes: indexSize + pointsSize,
        source_kind: "files",
        source_name: "index.bin, points.ply",
        calibration: JSON.stringify(VPS_IDENTITY),
      })
      .execute();
  });
  return { id, index, points };
}

/**
 * Both files are read where they were stored and checked before phones or the editor ever see them.
 * They cannot change afterwards: the upload addresses refuse to overwrite a stored file.
 */
async function completeFilesUpload(prefix: string) {
  const [indexSize, pointsSize] = await Promise.all([versionObjectSize(prefix, "index.bin"), versionObjectSize(prefix, "points.ply")]);
  if (indexSize === null || pointsSize === null) throw invalid("文件还没有上传完成，请重新上传");
  const [index, points] = await Promise.all([
    checkIndexFile(indexSize, (start, end) => readVersionRange(prefix, "index.bin", start, end)),
    checkPointsFile(pointsSize, (start, end) => readVersionRange(prefix, "points.ply", start, end)),
  ]);
  await writeVersionJson(prefix, "points.json", { format: "binary-ply-rgb-v1", pointCount: points.pointCount });
  return index;
}

export async function startMapUpload(actor: Actor, org: string, body: JsonRecord) {
  if (body.kind === "video") return startVideoUpload(actor, org, body);
  if (body.kind === "files") return startFilesUpload(actor, org, body);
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
  job: "import" | "localize" | "build",
  path: string,
  options: RequestInit,
  timeout: number,
) {
  const elastic = job === "localize" && process.env.VPS_LOCALIZE_URL;
  const endpoint = job === "build" ? process.env.VPS_BUILD_URL : elastic || process.env.VPS_WORKER_URL,
    token = job === "build" ? process.env.VPS_BUILD_TOKEN : elastic ? process.env.VPS_LOCALIZE_TOKEN : process.env.VPS_WORKER_TOKEN;
  if (!endpoint || !token)
    throw new ContentError("INTERNAL", job === "build" ? "尚未配置 VPS 建图服务" : "尚未配置 VPS 定位服务", undefined, 503);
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

/** The import service turns an uploaded COLMAP package into the index and the point preview. */
async function importSource(row: MapRow) {
  const prefix = row.storage_prefix;
  const [sourceUrl, indexPutUrl, previewPutUrl, densePreviewPutUrl] = await Promise.all([
    versionObjectUrl(prefix, "source.zip"),
    versionObjectUrl(prefix, "index.bin", true),
    versionObjectUrl(prefix, "points.json", true),
    versionObjectUrl(prefix, "points.ply", true),
  ]);
  const response = await callVpsWorker(
    "import",
    `/maps/${row.id}/prepare`,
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
  return {
    pointCount: requireInt(result.pointCount, "pointCount", 1, 2147483647),
    imageCount: requireInt(result.imageCount, "imageCount", 1, 2147483647),
  };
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
  if (row.source_kind === "video") throw invalid("视频地图由建图服务生成，不能这样完成");
  const { pointCount, imageCount } = row.source_kind === "files" ? await completeFilesUpload(row.storage_prefix) : await importSource(row);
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

async function mapRecord(row: MapRow, sceneCount: number, live: VpsBuildStatus | null = null, picture = true): Promise<VpsMapRecord> {
  const calibration = parseVpsCalibration(row.calibration);
  if (!calibration) throw new Error("Invalid VPS map calibration");
  const started = row.build_started_at ? new Date(row.build_started_at).getTime() : null;
  const state = row.ready_at ? "ready" : row.failed_at ? "failed" : started === null ? "uploading" : "building";
  let build: VpsMapRecord["build"] = null;
  if (row.source_kind === "video" && started !== null) {
    const status = live ?? parseVpsBuildStatus(row.build_status);
    const seen = status?.updatedAt ? Date.parse(status.updatedAt) : started;
    build = {
      ...(status ?? { attempt: null, state: "running", step: 1, steps: 9, stage: "starting", progress: 0, startedAt: null, updatedAt: null, issues: [], result: null }),
      stalled: state === "building" && Date.now() - seen > (status ? SILENT_MS : START_MS),
    };
  }
  return {
    id: row.id,
    mapId: row.map_id,
    name: row.name,
    state,
    source: row.source_kind === "video" ? "video" : row.source_kind === "files" ? "files" : "colmap-zip",
    sourceName: row.source_name,
    sourceBytes: Number(row.source_bytes),
    createdAt: new Date(row.created_at).toISOString(),
    readyAt: row.ready_at ? new Date(row.ready_at).toISOString() : null,
    calibration,
    pointCount: row.point_count,
    imageCount: row.image_count,
    sceneCount,
    // Like the point cloud, a picture of the place is for members who can edit.
    previewUrl: picture && state === "ready" && row.source_kind === "video" ? await versionObjectUrl(row.storage_prefix, "preview.jpg") : null,
    build,
  };
}

/** The build function reports to storage. Reading its report is what moves a map to ready or failed. */
async function followBuild(row: MapRow): Promise<{ row: MapRow; live: VpsBuildStatus | null }> {
  if (row.source_kind !== "video" || row.ready_at || row.failed_at || !row.build_started_at) return { row, live: null };
  const live = parseVpsBuildStatus(await readVersionJson(row.storage_prefix, "status.json"));
  // After a retry the report of the earlier attempt is still there until the new job writes its own.
  if (!live || live.attempt !== attemptOf(row.build_started_at)) return { row, live: null };
  if (live.state === "running") return { row, live };
  const outcome = live.result
    ? { point_count: live.result.pointCount, image_count: live.result.imageCount, ready_at: sql<Date>`now()` }
    : { failed_at: sql<Date>`now()` };
  const updated = await db
    .updateTable("vps_map_version")
    .set({ ...outcome, build_status: JSON.stringify(live) })
    .where("id", "=", row.id)
    .where("build_started_at", "=", row.build_started_at)
    .where("ready_at", "is", null)
    .where("failed_at", "is", null)
    .returningAll()
    .executeTakeFirst();
  // Another request recorded the same outcome a moment earlier.
  return { row: updated ?? (await findMap(row.organization_id, row.id)), live };
}

async function findMap(org: string, id: string) {
  const row = await db
    .selectFrom("vps_map_version")
    .selectAll()
    .where("id", "=", id)
    .where("organization_id", "=", org)
    .executeTakeFirst();
  if (!row) throw notFound("地图不存在");
  return row;
}

async function sceneCounts(exec: Executor, org: string) {
  const rows = await exec
    .selectFrom("scene")
    .select(["vps_map_version_id as id", (eb) => eb.fn.countAll<string>().as("scenes")])
    .where("organization_id", "=", org)
    .where("vps_map_version_id", "is not", null)
    .groupBy("vps_map_version_id")
    .execute();
  return new Map(rows.map((row) => [row.id, Number(row.scenes)]));
}

/** Everything the map page lists: finished maps, and recent ones that are still coming or failed. */
export async function listMapLibrary(actor: Actor, org: string): Promise<VpsMapRecord[]> {
  const { canWrite } = await requireOrgRead(db, actor, org);
  const rows = await db
    .selectFrom("vps_map_version")
    .selectAll()
    .where("organization_id", "=", org)
    .where((eb) =>
      eb.or([
        eb("ready_at", "is not", null),
        eb.and([
          eb("source_kind", "in", ["video", "files"]),
          // An upload that never finished cannot be continued once its page is gone.
          eb("created_at", ">", eb.case().when("build_started_at", "is", null).then(sql<Date>`now() - interval '12 hours'`).else(sql<Date>`now() - interval '7 days'`).end()),
        ]),
      ]),
    )
    .orderBy("created_at", "desc")
    .limit(200)
    .execute();
  const counts = await sceneCounts(db, org);
  return Promise.all(
    rows.map(async (stored) => {
      const { row, live } = await followBuild(stored);
      return mapRecord(row, counts.get(row.id) ?? 0, live, canWrite);
    }),
  );
}

export async function getMapRecord(actor: Actor, org: string, id: string): Promise<VpsMapRecord> {
  const { canWrite } = await requireOrgRead(db, actor, org);
  const { row, live } = await followBuild(await findMap(org, id));
  return mapRecord(row, (await sceneCounts(db, org)).get(row.id) ?? 0, live, canWrite);
}

/** Hand an uploaded video to the build function. Asking again while a job is alive starts nothing. */
export async function startMapBuild(actor: Actor, org: string, id: string, body: JsonRecord = {}): Promise<VpsMapRecord> {
  await requireOrgWrite(db, actor, org);
  const { row, live } = await followBuild(await findMap(org, id));
  if (row.source_kind !== "video") throw invalid("这张地图不是由视频生成的");
  const scenes = (await sceneCounts(db, org)).get(row.id) ?? 0;
  const current = await mapRecord(row, scenes, live);
  if (current.state === "ready" || (current.state === "building" && !current.build?.stalled)) return current;
  const prefix = row.storage_prefix;
  const source = videoObject(row);
  rejectUnknown(body, ["etags"]);
  const bytes = Number(row.source_bytes);
  let uploaded = await versionObjectSize(prefix, source);
  if (uploaded === null && row.video_upload_id && body.etags !== undefined) {
    await completeVideoUpload(prefix, source, bytes, row.video_upload_id, body.etags);
    uploaded = await versionObjectSize(prefix, source);
  }
  if (uploaded === null) throw invalid("视频还没有上传完成，请重新上传");
  if (uploaded !== bytes) throw invalid("视频大小不匹配，请重新上传");
  const [sourceUrl, status, index, points, manifest, preview] = await Promise.all([
    versionObjectUrl(prefix, source, false, BUILD_URL_SECONDS),
    versionObjectUrl(prefix, "status.json", true, BUILD_URL_SECONDS),
    versionObjectUrl(prefix, "index.bin", true, BUILD_URL_SECONDS),
    versionObjectUrl(prefix, "points.ply", true, BUILD_URL_SECONDS),
    versionObjectUrl(prefix, "points.json", true, BUILD_URL_SECONDS),
    versionObjectUrl(prefix, "preview.jpg", true, BUILD_URL_SECONDS),
  ]);
  // Claim the job first. Of two simultaneous requests only one gets past this line.
  const claim = db
    .updateTable("vps_map_version")
    // Milliseconds, so that the value read back in JavaScript still equals the stored one.
    .set({ build_started_at: sql<Date>`date_trunc('milliseconds', now())`, failed_at: null, build_status: null })
    .where("id", "=", id)
    .where("organization_id", "=", org)
    .where("ready_at", "is", null);
  const claimed = await (row.build_started_at
    ? claim.where("build_started_at", "=", row.build_started_at)
    : claim.where("build_started_at", "is", null)
  ).returningAll().executeTakeFirst();
  if (!claimed?.build_started_at) return getMapRecord(actor, org, id);
  const release = () =>
    db.updateTable("vps_map_version").set({ build_started_at: null }).where("id", "=", id).where("build_started_at", "=", claimed.build_started_at).execute();
  let response: Response;
  try {
    response = await callVpsWorker(
      "build",
      "/build",
      {
        method: "POST",
        // Function Compute answers at once and keeps the job running for as long as it takes.
        headers: { "Content-Type": "application/json", "X-Fc-Invocation-Type": "Async" },
        body: JSON.stringify({
          id,
          attempt: attemptOf(claimed.build_started_at),
          source: { url: sourceUrl, name: source, bytes: Number(row.source_bytes) },
          settings: isRecord(row.build_settings) ? row.build_settings : {},
          put: { status, index, points, manifest, preview },
        }),
      },
      30_000,
    );
  } catch (error) {
    await release();
    throw error;
  }
  if (!response.ok) {
    await release();
    if (response.status === 429) throw new ContentError("INTERNAL", "建图服务正忙，请稍后重试", undefined, 429);
    throw new ContentError("INTERNAL", "建图服务暂不可用，请重试", undefined, 503);
  }
  return mapRecord(claimed, scenes);
}

/**
 * Rename a map or move it in the scene. The calibration belongs to the map, so every scene
 * bound to it follows, and phones use it the next time they open such a scene.
 */
export async function updateMap(actor: Actor, org: string, id: string, body: JsonRecord): Promise<VpsMapRecord> {
  rejectUnknown(body, ["name", "calibration", "expectedCalibration"]);
  const name = body.name === undefined ? undefined : requireString(body.name, "name", { max: 200 });
  const calibration = body.calibration === undefined ? undefined : parseVpsCalibration(body.calibration);
  const expected = parseVpsCalibration(body.expectedCalibration);
  if (calibration === null) throw invalid("标定需要有效的原点、比例以及两个不平行的坐标轴");
  if (calibration && !expected) throw invalid("调整地图需要提供调整前的标定 expectedCalibration");
  if (name === undefined && !calibration) throw invalid("没有要保存的修改");
  return contentTransaction(async (trx) => {
    await lockOrgForWrite(trx, org);
    await requireOrgWrite(trx, actor, org);
    const row = await trx
      .selectFrom("vps_map_version")
      .selectAll()
      .where("id", "=", id)
      .where("organization_id", "=", org)
      .executeTakeFirst();
    if (!row) throw notFound("地图不存在");
    if (calibration) {
      if (!row.ready_at) throw invalid("地图生成完成后才能调整");
      const stored = parseVpsCalibration(row.calibration);
      // Someone else moved the map in the meantime. Saving would silently undo their change.
      if (!stored || !sameVpsCalibration(stored, expected!))
        throw new ContentError("LOCK_VERSION_CONFLICT", "地图已被其他人调整，请重新载入后再改");
    }
    const updated = await trx
      .updateTable("vps_map_version")
      .set({ ...(name === undefined ? {} : { name }), ...(calibration ? { calibration: JSON.stringify(calibration) } : {}) })
      .where("id", "=", id)
      .where("organization_id", "=", org)
      .returningAll()
      .executeTakeFirstOrThrow();
    return mapRecord(updated, (await sceneCounts(trx, org)).get(id) ?? 0);
  });
}
