import "server-only";
import { randomUUID } from "node:crypto";
import { invalid } from "@/lib/content-model/errors";
import { sql } from "@/lib/db";
import { parseForestConfig, parseForestPoint } from "../forest-input";
import { validateForestSites } from "../forest-state.server";
import type { ActivityKindServer } from "./server-types";

/** Planting and messages go through the kind's own endpoint, so it takes no shared records. */
export const forestServer: ActivityKindServer = {
  type: "forest",
  checkPoint(point, old) {
    const starter = point.forest?.starter;
    if (starter && starter.species !== "memory" && (!old?.forest || parseForestPoint(old.forest).starter?.species !== starter.species)) {
      throw invalid("只能预置记忆树");
    }
  },
  // Editing a starter keeps its discussion. Removing and planting again starts a new one.
  pointColumns: (point, old) => ({
    forest: point.forest ? JSON.stringify(point.forest) : null,
    starter_id: point.forest?.starter ? old?.starter_id ?? randomUUID() : null,
    starter_planted_at: point.forest?.starter ? old?.starter_planted_at ?? new Date() : null,
  }),
  // A copied starter is a new tree with no discussion.
  copyPoint: point => ({
    forest: point.forest ? JSON.stringify(point.forest) : null,
    starter_id: point.starter_id ? sql<string>`gen_random_uuid()` : null,
    starter_planted_at: point.starter_id ? new Date() : null,
  }),
  pointFields: row => row.forest ? { forest: parseForestPoint(row.forest) } : {},
  validate: (trx, activityId, area) => validateForestSites(trx, activityId, area),
  // Settings of older versions are dropped from the copy.
  copyConfig: stored => parseForestConfig(stored),
};
