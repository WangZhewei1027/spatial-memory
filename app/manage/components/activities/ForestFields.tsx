"use client";

import { useTranslation } from "react-i18next";
import { DEFAULT_FOREST_CONFIG, DEFAULT_FOREST_TITLE, type ActivityConfig, type ActivityLocation, type ActivityPointInput, type ForestPointConfig } from "@/lib/activities/contracts";
import { distanceMeters } from "@/lib/activities/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";

const ranges = {
  plantRadiusMeters: [5, 100], maxAccuracyMeters: [1, 50], maxLength: [1, 500],
  wiltDays: [1, 365],
} as const;
type Rule = keyof typeof ranges;
const rules = Object.keys(ranges) as Rule[];
const zones = ["plant", "observe", "forbid"] as const;
type RuleDraft = Record<Rule, string>;
type Translate = (key: string, values?: Record<string, string | number>) => string;

export function forestRulesDraft(config: ActivityConfig): RuleDraft {
  const draft = {} as RuleDraft;
  for (const rule of rules) draft[rule] = String(config[rule] ?? DEFAULT_FOREST_CONFIG[rule]);
  return draft;
}

function integer(value: string, label: string, [min, max]: readonly [number, number], t: Translate, inactiveDefault?: number) {
  const n = Number(value);
  if (!value.trim() || !Number.isInteger(n) || n < min || n > max) {
    if (inactiveDefault !== undefined) return inactiveDefault;
    throw new Error(t("activities.forest.rangeError", { label, min, max }));
  }
  return n;
}

export function forestRulesInput(draft: RuleDraft, existing: ActivityConfig, t: Translate): ActivityConfig {
  // Legacy ceremony trees still use this window, which the editor no longer exposes.
  const { ceremonyStart, ceremonyEnd } = existing;
  const config: ActivityConfig = ceremonyStart && ceremonyEnd ? { ceremonyStart, ceremonyEnd } : {};
  for (const rule of rules) config[rule] = integer(draft[rule], t(`activities.forest.${rule}`), ranges[rule], t);
  return config;
}

export function ForestRules({ draft, disabled, onChange }: {
  draft: RuleDraft; disabled: boolean; onChange: (value: RuleDraft) => void;
}) {
  const { t } = useTranslation();
  return <div className="space-y-3">
    <Text as="p" variant="bodySm" tone="subdued">{t("activities.forest.intro")}</Text>
    <details className="rounded-md border px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">{t("activities.forest.rules")}</summary>
      <div className="space-y-3 pt-3">
        {rules.map(rule => <div key={rule} className="space-y-1">
          <Label htmlFor={`forest-${rule}`}>{t(`activities.forest.${rule}`)}</Label>
          <Input id={`forest-${rule}`} type="number" min={ranges[rule][0]} max={ranges[rule][1]} step={1}
            disabled={disabled} value={draft[rule]} onChange={event => onChange({ ...draft, [rule]: event.target.value })} />
        </div>)}
      </div>
    </details>
  </div>;
}

export function forestSiteDraft(config?: ForestPointConfig | null) {
  return {
    zone: config?.zone ?? "plant", capacity: String(config?.capacity ?? 5), radiusMeters: String(config?.radiusMeters ?? 30),
    starter: !!config?.starter, existingStarter: config?.starter,
  };
}
type SiteDraft = ReturnType<typeof forestSiteDraft>;

export function forestSiteInput(draft: SiteDraft, t: Translate): ForestPointConfig {
  const { zone } = draft;
  const capacity = integer(draft.capacity, t("activities.forest.capacity"), [1, 50], t, zone === "plant" ? undefined : 5);
  const radiusMeters = integer(draft.radiusMeters, t("activities.forest.radiusMeters"), [5, 200], t, zone === "plant" ? 30 : undefined);
  const config: ForestPointConfig = { zone, capacity, radiusMeters, starter: null };
  if (zone === "plant" && draft.starter) {
    // Keep historical starter content intact when editing a site's other settings.
    config.starter = draft.existingStarter ?? { species: "memory", title: DEFAULT_FOREST_TITLE };
  }
  return config;
}

export function validateForestSites(points: ActivityPointInput[], center: ActivityLocation | null, radius: number, t: Translate, reveal: (index: number) => void) {
  const buffers = points.filter(p => p.state === "active" && p.location && p.forest && p.forest.zone !== "plant");
  points.forEach((point, index) => {
    if (point.state !== "active" || !point.location || point.forest?.zone !== "plant") return;
    const location = point.location;
    if (center && distanceMeters(location, center) > radius) {
      reveal(index);
      throw new Error(t("activities.forest.outOfArea", { name: point.name }));
    }
    const buffer = buffers.find(other => other.location && other.forest && distanceMeters(location, other.location) <= other.forest.radiusMeters);
    if (buffer) {
      reveal(index);
      throw new Error(t("activities.forest.overlap", { name: point.name, other: buffer.name }));
    }
  });
}

export function ForestSiteFields({ form, draft, disabled, onChange }: {
  form: string; draft: SiteDraft; disabled: boolean; onChange: (value: SiteDraft) => void;
}) {
  const { t } = useTranslation();
  const existing = draft.starter && draft.existingStarter;
  return <div className="space-y-4 border-t pt-4">
    <div className="space-y-2">
      <Label htmlFor="forest-zone">{t("activities.forest.zone")}</Label>
      <Select value={draft.zone} onValueChange={value => {
        const zone = zones.find(entry => entry === value);
        if (zone) onChange({ ...draft, zone });
      }} disabled={disabled}>
        <SelectTrigger id="forest-zone" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{zones.map(zone => <SelectItem key={zone} value={zone}>{t(`activities.forest.zones.${zone}`)}</SelectItem>)}</SelectContent>
      </Select>
      <Text as="p" variant="bodySm" tone="subdued">{t(`activities.forest.zoneHints.${draft.zone}`)}</Text>
    </div>
    {draft.zone !== "plant" ? <div className="space-y-2">
      {draft.starter && <Text as="p" variant="bodySm" tone="warning">{t("activities.forest.starterRemoved")}</Text>}
      <Label htmlFor="forest-buffer">{t("activities.forest.radiusMeters")}</Label>
      <Input id="forest-buffer" form={form} type="number" min={5} max={200} value={draft.radiusMeters}
        disabled={disabled} onChange={event => onChange({ ...draft, radiusMeters: event.target.value })} />
    </div> : <>
      <div className="space-y-2">
        <Label htmlFor="forest-capacity">{t("activities.forest.capacity")}</Label>
        <Input id="forest-capacity" form={form} type="number" min={1} max={50} value={draft.capacity}
          disabled={disabled} onChange={event => onChange({ ...draft, capacity: event.target.value })} />
      </div>
      <div className="space-y-2 border-t pt-4">
        <div className="flex items-center gap-2">
          <Checkbox id="forest-starter" checked={draft.starter} disabled={disabled}
            onCheckedChange={checked => onChange({ ...draft, starter: checked === true })} />
          <Label htmlFor="forest-starter">{t("activities.forest.starter")}</Label>
        </div>
        <Text as="p" variant="bodySm" tone="subdued">{t("activities.forest.starterHint")}</Text>
        {existing && (existing.title !== DEFAULT_FOREST_TITLE || existing.hook) &&
          <Text as="p" variant="bodySm" breakWord>{[existing.title, existing.hook].filter(Boolean).join(" · ")}</Text>}
      </div>
    </>}
  </div>;
}
