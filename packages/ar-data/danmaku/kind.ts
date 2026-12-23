import type { ActivityKindRules } from "../activities/kinds";
import { positiveSettings } from "../activities/state";

/** Messages left at a place. They fly into the AR view and stay around their activity. */
export const danmakuKind: ActivityKindRules = {
  type: "danmaku",
  order: 20,
  label: "留言",
  parseConfig: config => positiveSettings(config, ["checkinRadiusMeters", "maxLength"]),
};
