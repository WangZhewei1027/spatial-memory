import "server-only";
import { invalid } from "@/lib/content-model/errors";
import { isRecord, requireString } from "@/lib/content-model/input";
import { toIsoRequired } from "@/lib/content-model/tx.server";
import { db, sql } from "@/lib/db";
import type { ActivityLocation } from "../contracts";
import { DEFAULT_DANMAKU_MAX_LENGTH } from "../defaults";
import { locationSql } from "../geometry.server";
import { distanceMeters } from "../input";
import { publicQuery, type ActivityScope } from "../public.server";
import type { ActivityKindServer } from "./server-types";

export const danmakuServer: ActivityKindServer = {
  type: "danmaku",
  record: {
    kind: "danmaku",
    checkBody(_body, pointId) {
      if (pointId) throw invalid("弹幕不关联打卡点");
    },
    content: body => requireString(body.content, "content", { max: 500 }),
    check(input, config) {
      const limit = config.maxLength ?? DEFAULT_DANMAKU_MAX_LENGTH;
      if (!input.content || input.content.length > limit) throw invalid(`留言最多 ${limit} 字`);
    },
    // The phone shows its own message at once, in the shape of a listed one.
    reply: input => ({ file_type: "text", text_content: input.content, metadata: input.location }),
  },
};

function recordProjection(row: { id: string; activity_id: string; placement_id: string; content: string | null; metadata: unknown; render_config: unknown; longitude: number | null; latitude: number | null; created_at: Date | string }) {
  const metadata = isRecord(row.metadata) ? row.metadata : {};
  const render = isRecord(row.render_config) ? row.render_config : {};
  const attributes = { ...(isRecord(metadata.attributes) ? metadata.attributes : metadata) };
  delete attributes.submission_hash;
  delete attributes.channel;
  return { id: row.id, activity_id: row.activity_id, activity_placement_id: row.placement_id,
    file_type: "text", file_url: null, text_content: row.content,
    metadata: { ...attributes, ...(isRecord(render.display) ? render.display : {}), ...(row.longitude === null ? {} : { longitude: row.longitude, latitude: row.latitude }) },
    config: isRecord(render.config) ? render.config : {}, is_huge: false, create_at: toIsoRequired(row.created_at) };
}

/** The visible messages of enabled activities, nearest first when a position is given. */
export async function publicDanmaku(scope: ActivityScope, options: { placementId?: string; location?: ActivityLocation; radius?: number } = {}) {
  let query = publicQuery(db, scope).innerJoin("activity_record as r", "r.placement_id", "p.id")
    .clearSelect().select(["r.id", "r.activity_id", "r.placement_id", "r.content", "r.metadata", "r.render_config", "r.created_at",
      sql<number | null>`ST_X(r.location)`.as("longitude"), sql<number | null>`ST_Y(r.location)`.as("latitude")])
    .where("r.kind", "=", "danmaku").where("r.status", "=", "visible").where("a.type", "=", "danmaku");
  if (options.placementId) query = query.where("p.id", "=", options.placementId);
  if (options.location) {
    const point = locationSql(options.location);
    query = query.where(sql<boolean>`ST_DWithin(r.location::geography, ${point}::geography, ${options.radius ?? 5000}::float8)`)
      .orderBy(sql`ST_Distance(r.location::geography, ${point}::geography)`);
  }
  const rows = await query.orderBy("r.created_at", "desc").limit(500).execute();
  return rows.map((row) => ({ ...recordProjection(row),
    ...(options.location && row.longitude !== null && row.latitude !== null ? { distance: distanceMeters(options.location, { longitude: row.longitude, latitude: row.latitude }) } : {}) }));
}
