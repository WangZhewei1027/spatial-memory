"use client";

import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/typography";
import type { ActivityConfig } from "@/lib/activities/contracts";
import type { ActivityRulesEditor } from "./types";

/** Settings that are one number, such as a distance or a length. */
export function numberRule({ field, label, max, integer = false, fallback }: {
  field: "checkinRadiusMeters" | "maxLength"; label: string; max: number; integer?: boolean; fallback: number;
}): ActivityRulesEditor<string> {
  return {
    draft: (config: ActivityConfig) => String(config[field] ?? fallback),
    Fields: function NumberRule({ draft, disabled, onChange }) {
      const { t } = useTranslation();
      return <>
        <div className="space-y-2"><Label htmlFor="activity-rule">{t(label)}</Label><Input id="activity-rule" type="number" min={1} max={max} step={integer ? 1 : "any"} value={draft} disabled={disabled} onChange={(event) => onChange(event.target.value)} required /></div>
        <Text as="p" variant="bodySm" tone="subdued">{t("activities.sharedSettings")}</Text>
      </>;
    },
    input(draft, saved, t) {
      const rule = Number(draft);
      if (!Number.isFinite(rule) || rule < 1 || rule > max || (integer && !Number.isInteger(rule))) throw new Error(t("activities.invalidRule"));
      return { ...saved, [field]: rule };
    },
  };
}
