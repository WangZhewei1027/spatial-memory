/** What every kind of activity shares when visitors reach it without signing in. */
import "server-only";
import { invalid, notFound } from "@/lib/content-model/errors";
import { toIsoRequired, type Executor, type Trx } from "@/lib/content-model/tx.server";
import { sql } from "@/lib/db";
import type { ActivityLocation, ActivityRecordDto } from "./contracts";

export interface ActivityScope { workspaceId: string | null; organizationId: string | null }

/** Enabled activities on live maps of live teams. */
export function publicQuery(exec: Executor, scope: ActivityScope) {
  let query = exec.selectFrom("activity_placement as p")
    .innerJoin("activity as a", "a.id", "p.activity_id")
    .innerJoin("workspace as w", "w.id", "p.workspace_id")
    .innerJoin("organization as o", "o.id", "p.organization_id")
    .where("p.status", "=", "active").where("a.state", "=", "active")
    .where("w.archived_at", "is", null).where("o.archived_at", "is", null)
    .select(["p.id", "p.activity_id", "p.organization_id", "p.workspace_id", "w.name as workspace_name", "a.radius_meters",
      "a.name", "a.type", "a.config", sql<number | null>`ST_X(a.location)`.as("longitude"), sql<number | null>`ST_Y(a.location)`.as("latitude")]);
  if (scope.workspaceId) query = query.where("p.workspace_id", "=", scope.workspaceId);
  if (scope.organizationId) query = query.where("p.organization_id", "=", scope.organizationId);
  return query;
}

export async function lockPublicPlacement(trx: Trx, id: string) {
  const initial = await publicQuery(trx, { workspaceId: null, organizationId: null }).where("p.id", "=", id).executeTakeFirst();
  if (!initial) throw notFound("活动投放不存在或未启用");
  // Use the same order as management writes; check again after acquiring locks.
  await trx.selectFrom("organization").select("id").where("id", "=", initial.organization_id).forShare().execute();
  await trx.selectFrom("workspace").select("id").where("id", "=", initial.workspace_id).forShare().execute();
  await trx.selectFrom("activity").select("id").where("id", "=", initial.activity_id).forShare().execute();
  await trx.selectFrom("activity_placement").select("id").where("id", "=", id).forShare().execute();
  const row = await publicQuery(trx, { workspaceId: null, organizationId: null }).where("p.id", "=", id).executeTakeFirst();
  if (!row) throw notFound("活动投放不存在或未启用");
  return row;
}
export type PublicPlacement = Awaited<ReturnType<typeof lockPublicPlacement>>;

export function parseParticipant(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(value)) throw invalid("participant_id 必须是有效的设备参与标识");
  return value;
}

/** One record a visitor sends to an activity. */
export interface Submission {
  placementId: string; kind: ActivityRecordDto["kind"]; pointId: string | null; participantId: string | null;
  content: string | null; location: ActivityLocation | null; idempotencyKey: string | null;
}

/** What the visitor gets back for a stored record, new or replayed. */
export function recordReceipt(row: { id: string; activity_id: string; placement_id: string; point_id: string | null; kind: string; created_at: Date | string }) {
  return { id: row.id, activity_id: row.activity_id, placement_id: row.placement_id, point_id: row.point_id, kind: row.kind, created_at: toIsoRequired(row.created_at) };
}
export type RecordReceipt = ReturnType<typeof recordReceipt>;
