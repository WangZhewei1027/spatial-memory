import { asFileType } from "@/lib/assets/dto.server";
import {
  ensureAssetUse,
  loadWorkspaceAccessMany,
  type Actor,
  type WorkspaceAccess,
} from "@/lib/content-model/access.server";
import type {
  AssetFileType,
  GeoCoordinateDto,
  GeoPointInput,
  PlacementDto,
  PlacementRenderConfig,
  PlacementStatus,
  PlacementTargetDto,
  PlacementTargetInput,
  SceneState,
} from "@/lib/content-model/contracts";
import { ContentError, archived, invalid, notFound } from "@/lib/content-model/errors";
import { isRecord, isUuid, optionalString, rejectUnknown, requireNumber, requireUuid } from "@/lib/content-model/input";
import { parseRenderConfig } from "@/lib/content-model/payload";
import { lockKeys, toIsoRequired, type Executor, type Trx } from "@/lib/content-model/tx.server";
import { sql } from "@/lib/db";
import "server-only";

export const PLACEMENT_STATUSES: readonly PlacementStatus[] = ["active", "paused", "archived"];

/** Reads a stored status; legacy `draft` rows (no longer written) read as `paused`. */
export const asPlacementStatus = (value: string): PlacementStatus =>
  value === "active" || value === "archived" ? value : "paused";

/** Stored values matching a status filter; `paused` also matches legacy `draft` rows. */
export const storedPlacementStatuses = (status: PlacementStatus): string[] =>
  status === "paused" ? ["paused", "draft"] : [status];

// ───────────────────────── input parsing ─────────────────────────

export function parseGeoPoint(value: unknown, field = "location"): GeoPointInput | null {
  if (value === null) return null;
  if (!isRecord(value)) throw invalid(`${field} 必须是对象或 null`);
  const altitude = value.altitude === undefined || value.altitude === null ? null : requireNumber(value.altitude, `${field}.altitude`, -1e5, 1e5);
  return {
    longitude: requireNumber(value.longitude, `${field}.longitude`, -180, 180),
    latitude: requireNumber(value.latitude, `${field}.latitude`, -90, 90),
    altitude,
  };
}

/** A recognition target's own coordinate (ADR 0002): longitude and latitude only. */
export function parseCoordinate(value: unknown, field = "location"): GeoCoordinateDto | null {
  if (value === null) return null;
  if (!isRecord(value)) throw invalid(`${field} 必须是对象或 null`);
  rejectUnknown(value, ["longitude", "latitude"], `${field} `);
  return {
    longitude: requireNumber(value.longitude, `${field}.longitude`, -180, 180),
    latitude: requireNumber(value.latitude, `${field}.latitude`, -90, 90),
  };
}

export function parseTarget(value: unknown): PlacementTargetInput {
  if (!isRecord(value)) throw invalid("target 必须是对象");
  if (value.kind === "asset") return { kind: "asset", assetId: requireUuid(value.assetId, "target.assetId") };
  if (value.kind === "scene") return { kind: "scene", sceneId: requireUuid(value.sceneId, "target.sceneId") };
  throw invalid("target.kind 必须是 asset 或 scene");
}

export function parseTagIds(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 50) throw invalid("tagIds 必须是不超过 50 项的数组");
  return [...new Set(value.map((id) => requireUuid(id, "tagIds")))];
}

export function parseStatus(value: unknown): PlacementStatus | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !(PLACEMENT_STATUSES as readonly string[]).includes(value)) throw invalid("status 无效");
  return value as PlacementStatus;
}

export const parsePlacementName = (value: unknown) => optionalString(value, "name", { max: 200 });

export function pointSql(point: GeoPointInput) {
  return sql<string>`ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326)`;
}

// ───────────────────────── target resolution ─────────────────────────

export interface ResolvedTarget {
  kind: "asset" | "scene";
  assetId: string | null;
  sceneId: string | null;
  fileType: AssetFileType | "scene";
  /** The scene's legacy origin collection, if any. */
  sceneWorkspaceId: string | null;
  instanceCount: number;
}

/**
 * Check a placement target inside the write transaction (plan §4.4, team
 * workbench contract). The caller is a team writer of the target collection
 * (`target.canEdit`); any same-team content may be placed there:
 * - assets: same org, asset active (share lock) unless the asset
 *   is already this placement's target;
 * - scenes: same org, scene not archived unless unchanged. A scene
 *   is never copied to be placed into another collection.
 */
export async function resolveTargetForWrite(
  trx: Trx,
  actor: Actor,
  target: WorkspaceAccess,
  input: PlacementTargetInput,
  opts: { currentTarget?: { assetId: string | null; sceneId: string | null } } = {},
): Promise<ResolvedTarget> {
  if (input.kind === "asset") {
    const asset = await ensureAssetUse(trx, actor, input.assetId, target, { existingReference: opts.currentTarget?.assetId === input.assetId });
    return { kind: "asset", assetId: input.assetId, sceneId: null,
      fileType: asFileType(asset.file_type), sceneWorkspaceId: null, instanceCount: 1 };
  }
  const scene = await trx.selectFrom("scene").select(["id", "organization_id", "document", "workspace_id", "state"])
    .where("id", "=", input.sceneId).forShare().executeTakeFirst();
  if (!scene || scene.organization_id !== target.workspace.organization_id) throw notFound("场景不存在");
  if (opts.currentTarget?.sceneId !== scene.id) {
    if (!target.canEdit) throw new ContentError("FORBIDDEN", "组织查看者只能浏览团队内容");
    if (scene.state === "archived") throw archived("场景已归档，不能新建或切换投放");
  }
  const content = isRecord(scene.document) && isRecord(scene.document.content) ? scene.document.content : null;
  return { kind: "scene", assetId: null, sceneId: scene.id, fileType: "scene", sceneWorkspaceId: scene.workspace_id,
    instanceCount: Array.isArray(content?.instances) ? content.instances.length : 0 };

}

/**
 * Active placements need a discovery path the runtime supports (GPS or anchor).
 * A recognition-target association is its own discovery path: it may be active
 * before the target has a coordinate, and the editors mark it incomplete.
 */
export function assertDiscoverable(status: PlacementStatus, location: GeoPointInput | null, anchorId: string | null, target: ResolvedTarget): void {
  if (status !== "active" || target.fileType === "anchor") return;
  if (target.kind === "scene" && target.instanceCount === 0) throw invalid("空场景不能创建有效投放，请先添加对象并保存");
  if (!location && !anchorId) throw invalid("有效投放必须设置 GPS 位置或识别目标");
}

/**
 * Content can be mounted on a recognition target associated with this collection,
 * enabled or paused. A paused association or a target without a coordinate keeps
 * the content out of the mini-program; the editor says so instead of refusing.
 */
export async function assertAnchorUsable(trx: Executor, anchorId: string, target: WorkspaceAccess): Promise<void> {
  const anchor = await trx.selectFrom("asset as a")
    .innerJoin("placement as p", "p.asset_id", "a.id")
    .select("a.id").where("a.id", "=", anchorId).where("a.file_type", "=", "anchor")
    .where("a.organization_id", "=", target.workspace.organization_id)
    .where("p.workspace_id", "=", target.workspace.id).where("p.status", "!=", "archived")
    .executeTakeFirst();
  if (!anchor) throw invalid("识别目标必须已关联到本合集");
}

export const ANCHOR_LOCATION_FIXED = "识别目标的坐标在识别目标中设置，地图关联不保存坐标";

/** One enabled or paused association per collection and recognition target (ADR 0002). */
export async function assertSingleAssociation(trx: Trx, workspaceId: string, assetId: string, exceptPlacementId: string | null = null): Promise<void> {
  await lockKeys(trx, [`anchor-association:${workspaceId}:${assetId}`]);
  let query = trx.selectFrom("placement").select("id")
    .where("workspace_id", "=", workspaceId).where("asset_id", "=", assetId).where("status", "!=", "archived");
  if (exceptPlacementId) query = query.where("id", "!=", exceptPlacementId);
  if (await query.executeTakeFirst()) throw invalid("该识别目标已关联到本合集");
}

export async function replaceTags(trx: Trx, placementId: string, workspaceId: string, tagIds: string[]): Promise<void> {
  if (tagIds.length) {
    const tags = await trx.selectFrom("tag").select("id").where("id", "in", tagIds).where("workspace_id", "=", workspaceId).execute();
    if (tags.length !== tagIds.length) throw invalid("标签必须属于投放所在合集");
  }
  await trx.deleteFrom("placement_tag").where("placement_id", "=", placementId).execute();
  if (tagIds.length)
    await trx.insertInto("placement_tag").values(tagIds.map((tag_id) => ({ placement_id: placementId, tag_id, workspace_id: workspaceId }))).execute();
}

export interface PlacementFields {
  name?: string | null;
  location?: GeoPointInput | null;
  anchorId?: string | null;
  renderConfig?: unknown;
  /** Already-stored render config copied verbatim (e.g. migrated nested values); not re-parsed. */
  storedRenderConfig?: PlacementRenderConfig;
  status?: PlacementStatus;
  tagIds?: string[];
}

export function parsePlacementFields(body: Record<string, unknown>): PlacementFields {
  return {
    name: parsePlacementName(body.name),
    location: body.location === undefined ? undefined : parseGeoPoint(body.location),
    anchorId: body.anchorId === undefined ? undefined : body.anchorId === null ? null : requireUuid(body.anchorId, "anchorId"),
    renderConfig: body.renderConfig,
    status: parseStatus(body.status),
    tagIds: parseTagIds(body.tagIds),
  };
}

/** Insert one placement owned by `target` (caller holds the write locks). */
export async function insertPlacementTx(
  trx: Trx,
  actor: Actor,
  target: WorkspaceAccess,
  resolved: ResolvedTarget,
  fields: PlacementFields,
): Promise<string> {
  const status = fields.status ?? "active";
  const location = fields.location ?? null;
  const anchorId = fields.anchorId ?? null;
  const renderConfig: PlacementRenderConfig = fields.storedRenderConfig ?? parseRenderConfig(fields.renderConfig, resolved.fileType);
  if (resolved.fileType === "anchor") {
    if (location) throw invalid(ANCHOR_LOCATION_FIXED);
    if (status !== "archived") await assertSingleAssociation(trx, target.workspace.id, resolved.assetId ?? "");
  }
  assertDiscoverable(status, location, anchorId, resolved);
  if (anchorId) await assertAnchorUsable(trx, anchorId, target);
  const row = await trx
    .insertInto("placement")
    .values({
      organization_id: target.workspace.organization_id,
      workspace_id: target.workspace.id,
      name: fields.name ?? null,
      asset_id: resolved.assetId,
      scene_id: resolved.sceneId,
      location: location ? pointSql(location) : null,
      altitude: location?.altitude ?? null,
      anchor_id: anchorId,
      render_config: JSON.stringify(renderConfig),
      status,
      created_by: actor.userId,
      updated_by: actor.userId,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (fields.tagIds?.length) await replaceTags(trx, row.id, target.workspace.id, fields.tagIds);
  return row.id;
}

// ───────────────────────── DTOs ─────────────────────────

export const PLACEMENT_COLUMNS = [
  "p.id",
  "p.organization_id",
  "p.workspace_id",
  "p.name",
  "p.asset_id",
  "p.scene_id",
  "p.altitude",
  "p.anchor_id",
  "p.render_config",
  "p.status",
  "p.lock_version",
  "p.created_by",
  "p.updated_by",
  "p.created_at",
  "p.updated_at",
] as const;

export interface PlacementRow {
  id: string;
  organization_id: string;
  workspace_id: string;
  name: string | null;
  asset_id: string | null;
  scene_id: string | null;
  altitude: number | null;
  anchor_id: string | null;
  render_config: unknown;
  status: string;
  lock_version: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
  longitude: number | null;
  latitude: number | null;
}

export function placementQuery(exec: Executor) {
  return exec
    .selectFrom("placement as p")
    .select(PLACEMENT_COLUMNS)
    .select([sql<number | null>`ST_X(p.location)`.as("longitude"), sql<number | null>`ST_Y(p.location)`.as("latitude")]);
}

export async function loadPlacementRows(exec: Executor, ids: string[]): Promise<PlacementRow[]> {
  if (!ids.length) return [];
  const rows = await placementQuery(exec).where("p.id", "in", ids).execute();
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id): PlacementRow[] => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

export function renderConfigOf(value: unknown): PlacementRenderConfig {
  return isRecord(value) ? (value as PlacementRenderConfig) : {};
}

/** Pinned targets, collection tags and team-derived capabilities. */
export async function buildPlacementDtos(
  exec: Executor,
  actor: Actor,
  rows: PlacementRow[],
): Promise<PlacementDto[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const assetIds = rows.map((r) => r.asset_id).filter((id): id is string => !!id);
  const sceneIds = rows.map((r) => r.scene_id).filter((id): id is string => !!id);
  const [assets, scenes, tags] = await Promise.all([
    assetIds.length ? exec.selectFrom("asset").select(["id", "name", "file_type", "state", "lock_version",
      sql<number | null>`ST_X(location)`.as("longitude"), sql<number | null>`ST_Y(location)`.as("latitude")])
      .where("id", "in", assetIds).execute() : Promise.resolve([]),
    sceneIds.length ? exec.selectFrom("scene").select(["id", "name", "workspace_id", "state"])
      .where("id", "in", sceneIds).execute() : Promise.resolve([]),
    exec.selectFrom("placement_tag").select(["placement_id", "tag_id"]).where("placement_id", "in", ids).execute(),
  ]);
  const workspaceIds = [...new Set(rows.map((r) => r.workspace_id))];
  const access = await loadWorkspaceAccessMany(exec, actor, workspaceIds);
  const assetById = new Map(assets.map((v) => [v.id, v]));
  const sceneById = new Map(scenes.map((r) => [r.id, r]));

  return rows.map((row): PlacementDto => {
    let target: PlacementTargetDto;
    let location = row.longitude !== null && row.latitude !== null ? { longitude: row.longitude, latitude: row.latitude, altitude: row.altitude } : null;
    if (row.asset_id) {
      const v = assetById.get(row.asset_id);
      target = {
        kind: "asset", asset_id: row.asset_id, asset_name: v?.name ?? null,
        file_type: asFileType(v?.file_type ?? "document"), asset_state: v?.state === "archived" ? "archived" : "active",
        asset_lock_version: v?.lock_version ?? 0,
      };
      // An association shows its target's own coordinate, read-only here.
      if (v?.file_type === "anchor") location = v.longitude !== null && v.latitude !== null ? { longitude: v.longitude, latitude: v.latitude, altitude: null } : null;
    } else {
      const r = sceneById.get(row.scene_id ?? "");
      target = {
        kind: "scene", scene_id: row.scene_id ?? "", scene_name: r?.name ?? "",
        scene_workspace_id: r?.workspace_id ?? null,
        scene_state: (r?.state === "archived" ? "archived" : "active") as SceneState,
      };
    }
    const own = access.get(row.workspace_id);
    return {
      id: row.id,
      organization_id: row.organization_id,
      workspace_id: row.workspace_id,
      workspace_name: own?.canRead ? own?.workspace.name ?? null : null,
      name: row.name,
      target,
      location,
      anchor_id: row.anchor_id,
      render_config: renderConfigOf(row.render_config),
      status: asPlacementStatus(row.status),
      lock_version: row.lock_version,
      tag_ids: tags.filter((t) => t.placement_id === row.id).map((t) => t.tag_id),
      public_id: row.id,
      created_by: row.created_by,
      updated_by: row.updated_by,
      created_at: toIsoRequired(row.created_at),
      updated_at: toIsoRequired(row.updated_at),
      capabilities: {
        can_read: !!own?.canRead,
        can_edit: !!own?.canEdit,
        can_copy: !!own?.canEdit,
      },
    };
  });
}

/** Lock one placement row and its access for a mutation. */
export async function lockPlacement(trx: Trx, placementId: string): Promise<PlacementRow> {
  if (!isUuid(placementId)) throw notFound("投放不存在");
  const locked = await trx.selectFrom("placement").select("id").where("id", "=", placementId).forUpdate().executeTakeFirst();
  if (!locked) throw notFound("投放不存在");
  const [row] = await loadPlacementRows(trx, [placementId]);
  return row;
}

export function assertPlacementWritable(access: WorkspaceAccess | null): asserts access is WorkspaceAccess {
  if (!access?.canRead) throw notFound("投放不存在");
  if (!access.canEdit) {
    if (access.org.archived_at) throw archived("组织已归档，内容只读");
    if (access.workspace.archived_at) throw archived("合集已归档，投放只读");
    throw new ContentError("FORBIDDEN", "组织查看者只能浏览团队内容");
  }
}
