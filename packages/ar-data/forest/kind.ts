import type { ActivityKindRules } from "../activities/kinds";
import { parseForestConfig, parseForestPoint } from "./config";

/** Planting and tending trees in AR. It has its own page, endpoint and participant identity. */
export const forestKind: ActivityKindRules = {
  type: "forest",
  order: 40,
  label: "林路",
  // Versions before this kind existed reject a list that contains it.
  listQuery: "supports_forest=1",
  parseConfig: parseForestConfig,
  parsePoint: parseForestPoint,
};
