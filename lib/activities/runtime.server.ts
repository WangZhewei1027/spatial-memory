/** The public side of activities that every kind shares: the list, and the shared record endpoint. */
import "server-only";
import { loadAssetContents, primaryResource } from "@/lib/assets/dto.server";
import { ContentError, invalid } from "@/lib/content-model/errors";
import { isRecord, optionalUuid, rejectUnknown, requireEnum, requireIdempotencyKey, requireUuid } from "@/lib/content-model/input";
import { audit, contentTransaction, lockKeys, requestHash, type Executor } from "@/lib/content-model/tx.server";
import { db, sql } from "@/lib/db";
import type { PublicActivityDto } from "./contracts";
import { locationOf, locationSql } from "./geometry.server";
import { distanceMeters, effectiveConfig, parseLocation } from "./input";
import { ACTIVITY_TYPES, activityKind, typesHiddenFrom } from "./kinds";
import { KIND_POINT_FIELD_COLUMNS, RECORD_KINDS, recordRules, serverKind } from "./kinds/server";
import { lockPublicPlacement, parseParticipant, publicQuery, recordReceipt, type ActivityScope, type Submission } from "./public.server";

export { lockPublicPlacement, parseParticipant, type ActivityScope, type Submission } from "./public.server";

async function publicPoints(exec: Executor, activityId: string) {
  const rows = await exec.selectFrom("activity_point")
    .select(["id", "id as point_id", "name", "description", ...KIND_POINT_FIELD_COLUMNS, "image_asset_id", "reward_asset_id",
      sql<number | null>`ST_X(location)`.as("longitude"), sql<number | null>`ST_Y(location)`.as("latitude")])
    .where("activity_id", "=", activityId).where("state", "=", "active")
    .orderBy("ordinal").orderBy("id").execute();
  const contents = await loadAssetContents(exec, rows.flatMap((row) => [row.image_asset_id, row.reward_asset_id].filter((id): id is string => !!id)));
  return rows.map((row) => ({ ...row,
    image_url: row.image_asset_id ? primaryResource(contents.get(row.image_asset_id))?.url ?? null : null,
    reward_url: row.reward_asset_id ? primaryResource(contents.get(row.reward_asset_id))?.url ?? null : null,
  }));
}

/**
 * The enabled activities of a map or a team.
 * `clientFlags` are the query flags the client set to 1; a kind that needs a flag the client did not send is left out.
 */
export async function publicActivities(scope: ActivityScope, clientFlags: Iterable<string> = []): Promise<PublicActivityDto[]> {
  if (!scope.workspaceId && !scope.organizationId) throw invalid("请指定地图或团队");
  const hidden = typesHiddenFrom(clientFlags);
  const query = publicQuery(db, scope);
  const rows = await (hidden.length ? query.where("a.type", "not in", hidden) : query).orderBy("p.created_at").orderBy("p.id").execute();
  return Promise.all(rows.map(async (row) => {
    const type = requireEnum(row.type, "type", ACTIVITY_TYPES);
    const server = serverKind(type);
    const points = activityKind(type).points ? await publicPoints(db, row.activity_id) : [];
    return { id: row.id, activity_id: row.activity_id, workspace_id: row.workspace_id, workspace_name: row.workspace_name, type, name: row.name,
      config: effectiveConfig(type, row.config), location: locationOf(row), radius_meters: row.radius_meters,
      points: points.map((p) => ({ ...server.pointFields?.(p), id: p.id, point_id: p.point_id, name: p.name, description: p.description, image_url: p.image_url, reward_url: p.reward_url, latitude: p.latitude, longitude: p.longitude })),
    };
  }));
}

export function parseSubmission(value: unknown): Submission {
  if (!isRecord(value)) throw invalid("请求体必须是对象");
  const body = value;
  rejectUnknown(body, ["placement_id", "kind", "point_id", "participant_id", "content", "user_lat", "user_lng", "idempotency_key"]);
  const kind = requireEnum(body.kind, "kind", RECORD_KINDS);
  const rules = recordRules(kind);
  const pointId = optionalUuid(body.point_id, "point_id") ?? null;
  rules.checkBody(body, pointId);
  const location = parseLocation({ longitude: body.user_lng, latitude: body.user_lat });
  return { placementId: requireUuid(body.placement_id, "placement_id"), kind, pointId,
    participantId: parseParticipant(body.participant_id), content: rules.content(body),
    location, idempotencyKey: requireIdempotencyKey(body.idempotency_key) };
}

/** Stores one record. The kind of the activity decides what it accepts; range, replay and audit are shared. */
export async function submitActivityRecord(input: Submission) {
  return contentTransaction(async (trx) => {
    const placement = await lockPublicPlacement(trx, input.placementId);
    const type = requireEnum(placement.type, "type", ACTIVITY_TYPES);
    const rules = serverKind(type).record;
    if (!rules || rules.kind !== input.kind) throw invalid("记录类型与活动类型不匹配");
    const config = effectiveConfig(type, placement.config);
    const center = locationOf(placement);
    if (center && placement.radius_meters !== null && (!input.location || distanceMeters(center, input.location) > placement.radius_meters)) throw invalid("不在活动范围内");
    rules.check?.(input, config);
    const fingerprint = requestHash(input);
    if (input.participantId) {
      await lockKeys(trx, [`activity-record:${placement.id}:${input.participantId}`]);
      if (input.idempotencyKey) {
        const replay = await trx.selectFrom("activity_record").selectAll().where("placement_id", "=", placement.id).where("participant_id", "=", input.participantId)
          .where("idempotency_key", "=", input.idempotencyKey).executeTakeFirst();
        if (replay) {
          if (!isRecord(replay.metadata) || replay.metadata.submission_hash !== fingerprint) throw new ContentError("IDEMPOTENCY_CONFLICT", "请求标识已用于另一条记录");
          if (replay.status === "hidden") throw invalid("该记录已被隐藏，请联系活动管理员");
          return recordReceipt(replay);
        }
      }
    }
    const earlier = await rules.accept?.(trx, placement, input, config);
    if (earlier) return earlier;
    const row = await trx.insertInto("activity_record").values({ activity_id: placement.activity_id, placement_id: placement.id, organization_id: placement.organization_id,
      point_id: input.pointId, participant_id: input.participantId, kind: input.kind, content: input.content, location: locationSql(input.location), status: "visible",
      idempotency_key: input.idempotencyKey, metadata: JSON.stringify({ submission_hash: fingerprint, channel: "miniapp" }) }).returning(["id", "created_at"]).executeTakeFirstOrThrow();
    await audit(trx, { organizationId: placement.organization_id, workspaceId: placement.workspace_id, actorId: null, action: `activity.${input.kind}`, objectType: "activity_record", objectId: row.id });
    return { ...recordReceipt({ id: row.id, activity_id: placement.activity_id, placement_id: placement.id, point_id: input.pointId, kind: input.kind, created_at: row.created_at }),
      ...rules.reply?.(input) };
  });
}
