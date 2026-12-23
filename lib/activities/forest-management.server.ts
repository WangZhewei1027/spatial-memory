import "server-only";
import { assertOrgWritable, lockOrgForWrite, type Actor } from "@/lib/content-model/access.server";
import { archived, checkLockVersion, invalid, notFound } from "@/lib/content-model/errors";
import { optionalInt, rejectUnknown, requireEnum, requireRecord, requireUuid } from "@/lib/content-model/input";
import { audit, contentTransaction } from "@/lib/content-model/tx.server";
import { db, sql } from "@/lib/db";
import { FOREST_SPECIES, type ForestRecordDto } from "./contracts";
import { parseForestPoint } from "./forest-input";
import { mediaType, validateForestSites } from "./forest-state.server";
import { activityAccess, locationOf, locationSql } from "./service.server";

export async function forestRecords(actor: Actor, id: string): Promise<ForestRecordDto[]> {
  const { activity } = await activityAccess(db, actor, id);
  if (activity.type !== "forest") throw notFound();
  const rows = await db.selectFrom("forest_entry as e")
    .leftJoin("activity_point as p", "e.point_id", "p.id")
    .leftJoin("forest_entry as t", "e.tree_id", "t.id")
    .where("e.activity_id", "=", id).orderBy("e.created_at", "desc")
    .select(["e.id", "e.kind", "e.status", "e.lock_version", "e.created_at", "e.placement_id", "e.point_id", "e.tree_id",
      "e.content", "e.longitude", "e.latitude", "e.media_mime", "e.hook", "e.open_at", "e.species", "e.branch",
      "p.forest", "p.starter_id", "t.content as title", "t.species as tree_species",
      sql<number | null>`coalesce(ST_X(p.location), t.longitude, e.longitude)`.as("lng"),
      sql<number | null>`coalesce(ST_Y(p.location), t.latitude, e.latitude)`.as("lat")]).execute();
  const reports = new Map((await db.selectFrom("forest_action as r").innerJoin("activity_placement as p", "p.id", "r.placement_id")
    .where("p.activity_id", "=", id).where("r.action", "=", "report")
    .select(["r.tree_id", sql<number>`count(distinct r.member_id)::int`.as("count")]).groupBy("r.tree_id").execute())
    .map(r => [r.tree_id, r.count]));
  return rows.map(r => {
    const starter = r.tree_id && r.tree_id === r.starter_id && r.forest ? parseForestPoint(r.forest).starter : null;
    const sealed = r.open_at && +r.open_at > Date.now();
    const species = r.species ?? r.tree_species ?? starter?.species;
    return {
      id: r.id, placement_id: r.placement_id, point_id: r.point_id, lock_version: r.lock_version, created_at: r.created_at.toISOString(),
      kind: requireEnum(r.kind, "kind", ["proposal", "tree", "leaf"]),
      status: requireEnum(r.status, "status", ["visible", "hidden", "pending", "approved", "rejected"]),
      tree_title: r.kind === "tree" ? r.content : r.title ?? starter?.title ?? null,
      species: species ? requireEnum(species, "species", FOREST_SPECIES) : null,
      location: r.kind === "proposal" ? locationOf(r) : locationOf({ longitude: r.lng, latitude: r.lat }),
      content: sealed ? "⏳ " + r.open_at?.toISOString() : [r.branch, r.content, r.hook].filter(Boolean).join(" · "),
      reports: reports.get(r.id) ?? 0,
      media_type: sealed ? null : mediaType(r.media_mime),
      media_url: sealed || !r.media_mime ? null : `/api/activities/${id}/forest/media/${r.id}`,
    };
  });
}

export async function moderateForest(actor: Actor, activityId: string, value: unknown) {
  const body = requireRecord(value, "record");
  rejectUnknown(body, ["id", "expectedLockVersion", "status"]);
  const id = requireUuid(body.id, "id");
  return contentTransaction(async trx => {
    const { access, activity } = await activityAccess(trx, actor, activityId);
    if (activity.type !== "forest") throw notFound();
    assertOrgWritable(access);
    await lockOrgForWrite(trx, activity.organization_id);
    const locked = await trx.selectFrom("activity").select(["state", "radius_meters",
      sql<number | null>`ST_X(location)`.as("longitude"), sql<number | null>`ST_Y(location)`.as("latitude")])
      .where("id", "=", activityId).forUpdate().executeTakeFirstOrThrow();
    if (locked.state !== "active") throw archived("请先恢复活动");
    const row = await trx.selectFrom("forest_entry").select(["id", "kind", "status", "lock_version", "longitude", "latitude", "content"])
      .where("id", "=", id).where("activity_id", "=", activityId).forUpdate().executeTakeFirst();
    if (!row) throw notFound();
    checkLockVersion(optionalInt(body.expectedLockVersion, "expectedLockVersion", 1), row.lock_version, "林路记录");
    const proposal = row.kind === "proposal";
    const status = proposal ? requireEnum(body.status, "status", ["approved", "rejected"]) : requireEnum(body.status, "status", ["visible", "hidden"]);
    if (proposal && row.status !== "pending") throw invalid("该点位申请已处理");
    if (status === "approved") {
      const count = await trx.selectFrom("activity_point").where("activity_id", "=", activityId)
        .select(sql<number>`count(*)::int`.as("total")).executeTakeFirstOrThrow();
      if (count.total >= 500) throw invalid("已达到点位上限");
      await trx.insertInto("activity_point").values({ activity_id: activityId, organization_id: activity.organization_id, name: row.content,
        ordinal: count.total, location: locationSql(locationOf(row)), forest: JSON.stringify(parseForestPoint({ zone: "plant" })) }).execute();
      await trx.updateTable("activity").set({ updated_by: actor.userId, updated_at: new Date(), lock_version: sql`lock_version + 1` })
        .where("id", "=", activityId).execute();
    }
    await trx.updateTable("forest_entry").set({ status, lock_version: row.lock_version + 1 }).where("id", "=", id).execute();
    if (status === "approved" || (row.kind === "tree" && status === "visible")) {
      await validateForestSites(trx, activityId, { location: locationOf(locked), radius_meters: locked.radius_meters });
    }
    await audit(trx, { actorId: actor.userId, organizationId: activity.organization_id, action: "forest.moderate",
      objectType: "activity_record", objectId: id, details: { status, activityId } });
    return { id };
  });
}
