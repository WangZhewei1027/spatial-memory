import "server-only";
import { invalid, notFound } from "@/lib/content-model/errors";
import { db, sql } from "@/lib/db";
import { locationOf } from "../geometry.server";
import { distanceMeters } from "../input";
import { parseParticipant, publicQuery, recordReceipt } from "../public.server";
import type { ActivityKindServer } from "./server-types";

export const shopCheckinServer: ActivityKindServer = {
  type: "shop_checkin",
  record: {
    kind: "checkin",
    checkBody(body, pointId) {
      if (!pointId) throw invalid("打卡需要 point_id");
      if (body.content != null) throw invalid("打卡不接受留言内容");
    },
    content: () => null,
    /** A visitor checks in once at each point; a second request returns the first record. */
    async accept(trx, placement, input, config) {
      if (!input.participantId || !input.pointId || !input.location) throw invalid("打卡需要参与标识、打卡点和位置");
      const point = await trx.selectFrom("activity_point")
        .select(["id", sql<number | null>`ST_X(location)`.as("longitude"), sql<number | null>`ST_Y(location)`.as("latitude")])
        .where("activity_id", "=", placement.activity_id).where("id", "=", input.pointId).where("state", "=", "active").executeTakeFirst();
      const target = point ? locationOf(point) : null;
      if (!target) throw invalid("打卡点尚未设置位置或未启用");
      if (distanceMeters(target, input.location) > (config.checkinRadiusMeters ?? 50)) throw invalid("距离打卡点太远，请靠近后再试");
      const existing = await trx.selectFrom("activity_record").selectAll().where("placement_id", "=", placement.id).where("participant_id", "=", input.participantId)
        .where("point_id", "=", input.pointId).where("kind", "=", "checkin").executeTakeFirst();
      if (!existing) return null;
      if (existing.status === "hidden") throw invalid("该打卡记录已被隐藏，请联系活动管理员");
      return recordReceipt(existing);
    },
  },
};

/** The points one visitor has checked in at, for one map's activity. */
export async function activityProgress(placementId: string, participantId: string) {
  const placement = await publicQuery(db, { workspaceId: null, organizationId: null }).where("p.id", "=", placementId).where("a.type", "=", "shop_checkin").executeTakeFirst();
  if (!placement) throw notFound("活动投放不存在或未启用");
  const rows = await db.selectFrom("activity_record as r").innerJoin("activity_point as point", "point.id", "r.point_id")
    .select("r.point_id").where("r.placement_id", "=", placementId).where("r.activity_id", "=", placement.activity_id)
    .where("r.participant_id", "=", parseParticipant(participantId)).where("r.kind", "=", "checkin")
    .where("r.status", "=", "visible").where("point.state", "=", "active").execute();
  return { point_ids: rows.map((row) => row.point_id) };
}
