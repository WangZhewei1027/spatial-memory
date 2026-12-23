import type { ActivityKindRules } from "../activities/kinds";
import { positiveSettings } from "../activities/state";

/** Check-in at fixed points. It draws nothing in AR; the AR view only points the way. */
export const shopKind: ActivityKindRules = {
  type: "shop_checkin",
  order: 30,
  label: "打卡",
  parseConfig: config => positiveSettings(config, ["checkinRadiusMeters", "maxLength"]),
};
