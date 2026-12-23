import { rejectUnknown, requireNumber, requireRecord } from "@/lib/content-model/input";
import type { ActivityKind } from "./types";

/** Visitors check in at fixed points; the only setting is how close they must be. */
export const shopCheckin: ActivityKind = {
  type: "shop_checkin",
  parseConfig(value) {
    const body = requireRecord(value, "config");
    rejectUnknown(body, ["checkinRadiusMeters"], "config");
    return body.checkinRadiusMeters === undefined ? {} : { checkinRadiusMeters: requireNumber(body.checkinRadiusMeters, "checkinRadiusMeters", 1, 1000) };
  },
  effectiveConfig(stored) {
    const n = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>).checkinRadiusMeters : undefined;
    return { checkinRadiusMeters: typeof n === "number" && Number.isFinite(n) && n >= 1 && n <= 1000 ? n : 50 };
  },
  points: {},
};
