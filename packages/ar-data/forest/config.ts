/** What the server sends for this kind of activity: its settings and its points. */
import { activityObject, validActivityLocation, type ActivityPoint } from "../activities/state";

// Historical trees may still use another species. New plantings always use memory.
export const FOREST_SPECIES = ["memory", "question", "chronicle", "dialogue", "ceremony", "route"] as const;
export type ForestSpecies = typeof FOREST_SPECIES[number];
export interface ForestPointConfig {
  zone: "plant" | "observe" | "forbid";
  capacity: number;
  radiusMeters: number;
  starter?: { species: ForestSpecies; title: string; hook?: string | null } | null;
}
export interface ForestConfig {
  maxLength?: number; plantRadiusMeters?: number; maxAccuracyMeters?: number; wiltDays?: number;
  ceremonyStart?: string; ceremonyEnd?: string;
}

// A point of this kind carries its planting rules. The generic point type stays unaware of them.
declare module "../activities/state" {
  interface ActivityPoint { forest?: ForestPointConfig }
}

function forestPointConfig(value: unknown): ForestPointConfig {
  const data = activityObject(value);
  if (!data || (data.zone !== "plant" && data.zone !== "observe" && data.zone !== "forbid") ||
    typeof data.capacity !== "number" || !Number.isInteger(data.capacity) || data.capacity < 1 || data.capacity > 50 ||
    typeof data.radiusMeters !== "number" || !Number.isFinite(data.radiusMeters) || data.radiusMeters < 5 || data.radiusMeters > 200) {
    throw new Error("林路点位配置错误");
  }
  const point: ForestPointConfig = { zone: data.zone, capacity: data.capacity, radiusMeters: data.radiusMeters };
  if (data.starter != null) {
    const starter = activityObject(data.starter);
    const species = FOREST_SPECIES.find(value => value === starter?.species);
    if (data.zone !== "plant" || !starter || !species || typeof starter.title !== "string" ||
      (starter.hook != null && typeof starter.hook !== "string")) throw new Error("林路主题树配置错误");
    point.starter = { species, title: starter.title, hook: starter.hook };
  }
  return point;
}

export function parseForestConfig(config: Record<string, unknown>): ForestConfig {
  const settings: ForestConfig = {};
  for (const key of ["maxLength", "plantRadiusMeters", "maxAccuracyMeters", "wiltDays"] as const) {
    const n = config[key];
    if (n === undefined) continue;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 1) throw new Error("林路配置格式错误");
    settings[key] = n;
  }
  for (const key of ["ceremonyStart", "ceremonyEnd"] as const) {
    const date = config[key];
    if (date == null) continue;
    if (typeof date !== "string" || !Number.isFinite(Date.parse(date))) throw new Error("林路花期格式错误");
    settings[key] = date;
  }
  return settings;
}

export function parseForestPoint(raw: Record<string, unknown>, point: ActivityPoint): ActivityPoint {
  if (!validActivityLocation(raw)) throw new Error("林路点位缺少坐标");
  return { forest: forestPointConfig(raw.forest), ...point };
}
