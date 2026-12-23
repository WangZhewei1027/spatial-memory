import type { KeyValueStorage } from "../platform";

/** Public activity contracts and local presentation rules. Participant IDs identify a device, not an account. */
export interface ActivityLocation {
  latitude: number;
  longitude: number;
}

/** A kind of activity may add its own fields to a point (see its definition's `parsePoint`). */
export interface ActivityPoint {
  /** Fixed point identity owned by the activity; the same point is shared across maps. */
  id: string;
  point_id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  reward_url: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface ActivityPlacement {
  id: string;
  activity_id: string;
  workspace_id: string;
  workspace_name: string;
  /** The kind of activity; its definition is found through the activity registry. */
  type: string;
  name: string;
  /** Includes the map name when browsing all maps in a team. */
  display_name: string;
  /** Settings as the kind's definition parsed them. */
  config: Record<string, any>;
  location: ActivityLocation | null;
  radius_meters: number | null;
  points: ActivityPoint[];
}

export interface ActivitySubmission {
  placement_id: string;
  kind: string;
  point_id?: string;
  content?: string;
  user_lat: number;
  user_lng: number;
  participant_id: string;
  idempotency_key: string;
}

const PARTICIPANT_KEY = "activity:participant:v1";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function activityRequestKey(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (letter) => {
    const digit = Math.floor(Math.random() * 16);
    return (letter === "x" ? digit : (digit & 3) | 8).toString(16);
  });
}

/** Stable across app launches when device storage is available. Never used as authentication. */
export function createActivityParticipant(storage: KeyValueStorage) {
  let sessionParticipant = "";
  return function activityParticipantId(): string {
    if (sessionParticipant) return sessionParticipant;
    try {
      const saved: unknown = storage.get(PARTICIPANT_KEY);
      if (typeof saved === "string" && UUID.test(saved)) sessionParticipant = saved;
    } catch (_) {}
    if (!sessionParticipant) {
      sessionParticipant = activityRequestKey();
      try { storage.set(PARTICIPANT_KEY, sessionParticipant); } catch (_) {}
    }
    return sessionParticipant;
  };
}

export function activityObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function validActivityLocation(value: unknown): value is ActivityLocation {
  const location = activityObject(value);
  return !!location && typeof location.latitude === "number" && Number.isFinite(location.latitude) && Math.abs(location.latitude) <= 90 &&
    typeof location.longitude === "number" && Number.isFinite(location.longitude) && Math.abs(location.longitude) <= 180;
}

/** Settings that must be positive numbers when present. Kinds share this rule for their simple options. */
export function positiveSettings(config: Record<string, unknown>, keys: readonly string[], message = "活动配置格式错误") {
  for (const key of keys) {
    const setting = config[key];
    if (setting !== undefined && (typeof setting !== "number" || !Number.isFinite(setting) || setting <= 0)) throw new Error(message);
  }
  return config;
}

export function activityDistance(a: unknown, b: unknown): number | null {
  if (!validActivityLocation(a) || !validActivityLocation(b)) return null;
  const rad = Math.PI / 180;
  const sinLat = Math.sin((b.latitude - a.latitude) * rad / 2);
  const sinLng = Math.sin((b.longitude - a.longitude) * rad / 2);
  const term = sinLat * sinLat + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * sinLng * sinLng;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, term)));
}

export function withinActivityScope(activity: ActivityPlacement | null, location: unknown): boolean {
  if (!activity || !validActivityLocation(location)) return false;
  if (activity.radius_meters === null) return true;
  const distance = activityDistance(location, activity.location);
  return distance !== null && distance <= activity.radius_meters;
}
