import { invalid } from "@/lib/content-model/errors";
import { optionalString, optionalUuid, rejectUnknown, requireEnum, requireInt, requireNumber, requireRecord, requireString, requireUuid } from "@/lib/content-model/input";
import type { ActivityConfig, ActivityLocation, ActivityPointInput, ActivityType } from "./contracts";
import { activityKind } from "./kinds";

/** Checks the settings an editor sent for one kind of activity. */
export function parseActivityConfig(value: unknown, type: ActivityType): ActivityConfig {
  return activityKind(type).parseConfig(value);
}

/** Stored settings with the kind's defaults filled in. */
export function effectiveConfig(type: ActivityType, base: unknown): ActivityConfig {
  return activityKind(type).effectiveConfig(base);
}

export function parseLocation(value: unknown, field = "location"): ActivityLocation | null {
  if (value === null) return null;
  const body = requireRecord(value, field);
  rejectUnknown(body, ["longitude", "latitude"], field);
  return { longitude: requireNumber(body.longitude, `${field}.longitude`, -180, 180), latitude: requireNumber(body.latitude, `${field}.latitude`, -90, 90) };
}

/** The activity owns its participation area; omitted update fields retain it. */
export function parseActivityArea(body: Record<string, unknown>, previous?: { location: ActivityLocation | null; radius_meters: number | null }) {
  const location = body.location === undefined ? previous?.location ?? null : parseLocation(body.location);
  const radius = body.radiusMeters === undefined ? previous?.radius_meters ?? null
    : body.radiusMeters === null ? null : requireNumber(body.radiusMeters, "radiusMeters", 1, 100000);
  if ((location === null) !== (radius === null)) throw invalid("活动范围需要同时设置中心位置和半径；整地图活动请同时留空");
  return { location, radius_meters: radius };
}

export function parsePoints(value: unknown, type: ActivityType): ActivityPointInput[] {
  if (!Array.isArray(value) || value.length > 500) throw invalid("points 必须是最多 500 项的数组");
  const ids = new Set<string>();
  const rules = activityKind(type).points;
  return value.map((item, ordinal): ActivityPointInput => {
    const body = requireRecord(item, "point");
    rejectUnknown(body, ["id", "name", "description", "ordinal", "imageAssetId", "rewardAssetId", "location", "state", ...(rules?.fields ?? [])], "point");
    rules?.check?.(body);
    const id = body.id === undefined ? undefined : requireUuid(body.id, "point.id");
    if (id && ids.has(id)) throw invalid("打卡点 ID 不能重复");
    if (id) ids.add(id);
    return {
      ...rules?.parse?.(body),
      ...(id ? { id } : {}), name: requireString(body.name, "point.name"),
      description: optionalString(body.description, "point.description", { max: 5000 }) ?? null,
      ordinal: body.ordinal === undefined ? ordinal : requireInt(body.ordinal, "point.ordinal", 0, 100000),
      imageAssetId: optionalUuid(body.imageAssetId, "point.imageAssetId") ?? null,
      rewardAssetId: optionalUuid(body.rewardAssetId, "point.rewardAssetId") ?? null,
      ...(body.location === undefined ? {} : { location: parseLocation(body.location, "point.location") }),
      state: body.state === undefined ? "active" : requireEnum(body.state, "point.state", ["active", "archived"] as const),
    };
  });
}

/** WGS84 great-circle distance, in meters; used for server-side participation rules. */
export function distanceMeters(a: ActivityLocation, b: ActivityLocation): number {
  const rad = Math.PI / 180;
  const h = Math.sin((a.latitude - b.latitude) * rad / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((a.longitude - b.longitude) * rad / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}
