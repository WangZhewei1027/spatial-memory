"use client";

import { Trees } from "lucide-react";
import { ForestRules, ForestSiteFields, forestRulesDraft, forestRulesInput, forestSiteDraft, forestSiteInput, validateForestSites } from "../ForestFields";
import { ForestRecords } from "../ForestRecords";
import type { ActivityKindEditor, ActivityPointsEditor, ActivityRulesEditor } from "./types";

type SiteDraft = ReturnType<typeof forestSiteDraft>;

const rules: ActivityRulesEditor<ReturnType<typeof forestRulesDraft>> = {
  draft: forestRulesDraft,
  Fields: ForestRules,
  input: forestRulesInput,
};

const points: ActivityPointsEditor<SiteDraft> = {
  labels: "activities.forest",
  tab: "activities.forest.point",
  details: "activities.forest.pointDetails",
  draft: point => forestSiteDraft(point?.forest),
  Fields: function ForestPointFields({ form, point, disabled, onChange }) {
    return <ForestSiteFields form={form} draft={point.extra} disabled={disabled} onChange={extra => onChange({ extra })} />;
  },
  input(point, location, t) {
    if (!location && point.state === "active") throw new Error(t("activities.forest.siteLocationRequired"));
    return { forest: forestSiteInput(point.extra, t) };
  },
  validate: validateForestSites,
  markerName(point, label, t) {
    const zone = t(`activities.forest.zones.${point.extra.zone}`);
    return `${label} · ${point.extra.zone === "plant" ? zone : t("activities.forest.bufferLabel", { zone, radius: point.extra.radiusMeters })}`;
  },
  status: point => `activities.forest.zones.${point.extra.zone}`,
};

export const forestEditor: ActivityKindEditor = {
  type: "forest",
  icon: Trees,
  area: true,
  rules,
  points,
  Records: ForestRecords,
};
