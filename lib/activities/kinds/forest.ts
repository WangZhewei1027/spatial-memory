import { invalid } from "@/lib/content-model/errors";
import { parseForestConfig, parseForestPoint } from "../forest-input";
import type { ActivityKind } from "./types";

/** Visitors plant trees and leave messages on them. Sites are optional and carry their own planting rules. */
export const forest: ActivityKind = {
  type: "forest",
  clientFlag: "supports_forest",
  parseConfig: value => parseForestConfig(value, "input"),
  effectiveConfig: stored => parseForestConfig(stored),
  normaliseOnSave: true,
  points: {
    optional: true,
    fields: ["forest"],
    check(body) {
      if (body.imageAssetId != null || body.rewardAssetId != null || (body.state !== "archived" && !body.location)) {
        throw invalid("启用的林路点位需要坐标，不能关联打卡图片");
      }
    },
    parse: body => ({ forest: parseForestPoint(body.forest) }),
  },
};
