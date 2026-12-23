import { rejectUnknown, requireInt, requireRecord } from "@/lib/content-model/input";
import { DEFAULT_DANMAKU_MAX_LENGTH } from "../defaults";
import type { ActivityKind } from "./types";

/** Visitors leave short messages; the only setting is how long one may be. */
export const danmaku: ActivityKind = {
  type: "danmaku",
  parseConfig(value) {
    const body = requireRecord(value, "config");
    rejectUnknown(body, ["maxLength"], "config");
    return body.maxLength === undefined ? {} : { maxLength: requireInt(body.maxLength, "maxLength", 1, 500) };
  },
  effectiveConfig(stored) {
    const n = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>).maxLength : undefined;
    return { maxLength: typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 500 ? n : DEFAULT_DANMAKU_MAX_LENGTH };
  },
  noPoints: "弹幕活动不包含打卡点",
};
