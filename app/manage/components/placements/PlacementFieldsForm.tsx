"use client";

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Crosshair } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/typography";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PlacementDto, PlacementStatus } from "@/lib/content-model/contracts";
import { FieldLabel } from "../AssetEditor/FieldLabel";
import { PlacementFieldGroup } from "./PlacementFieldGroup";
import { AssetTagEditor } from "../AssetEditor/fields/AssetTagEditor";
import { usePlacementStore } from "../../lib/placement-store";
import { placementFileType } from "../../lib/placement-to-viewer";
import { AnchorPicker } from "./AnchorPicker";
import { usePlacementMap } from "./PlacementMapContext";
import { PlacementLocationFields } from "./PlacementLocationFields";
import { PlacementRenderFields } from "./PlacementRenderFields";
import type { FormProblem, PlacementFormValues } from "./usePlacementForm";

const EDITABLE_STATUSES: PlacementStatus[] = ["active", "paused"];

interface PlacementFieldsFormProps {
  placement: PlacementDto;
  values: PlacementFormValues;
  editable: boolean;
  problem: FormProblem | null;
  onChange: (patch: Partial<PlacementFormValues>) => void;
}

/** Fields that belong to the placement itself (not to the source content). */
export function PlacementFieldsForm({ placement, values, editable, problem, onChange }: PlacementFieldsFormProps) {
  const { t } = useTranslation();
  const { tx, tags, workspaceId, anchors } = usePlacementMap();
  const id = useId();
  const type = placementFileType(placement);
  const statuses = placement.status === "archived" ? [...EDITABLE_STATUSES, "archived" as const] : EDITABLE_STATUSES;
  // Any team target can be mounted (ADR 0003); one without a coordinate is never recognized.
  const chosen = values.anchorId ? anchors.find((anchor) => anchor.id === values.anchorId) ?? null : null;
  const mounted = chosen ? { name: chosen.name, location: chosen.location } : placement.anchor?.id === values.anchorId ? placement.anchor : null;
  const hidden = !!mounted && !mounted.location;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,6rem)] gap-2">
      <div className="space-y-1">
        <FieldLabel htmlFor={`${id}-name`}>{tx("contentModel.integration.map.field.name")}</FieldLabel>
        <Input id={`${id}-name`} value={values.name} disabled={!editable} placeholder={tx("contentModel.integration.map.field.namePlaceholder")} onChange={(event) => onChange({ name: event.target.value })} />
      </div>

      <div className="space-y-1">
        <FieldLabel htmlFor={`${id}-status`}>{tx("contentModel.integration.map.field.status")}</FieldLabel>
        <Select value={values.status} disabled={!editable} onValueChange={(value) => onChange({ status: value as PlacementStatus })}>
          <SelectTrigger id={`${id}-status`} className="text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            {statuses.map((status) => (
              <SelectItem key={status} value={status} disabled={status === "archived"}>{t(`contentModel.placement.status.${status}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {placement.status === "archived" && <p className="text-xs text-muted-foreground">{tx("contentModel.integration.map.field.archivedHint")}</p>}
      </div>
      </div>

      <div className="space-y-1 border-t pt-2">
        <PlacementLocationFields
          longitude={values.longitude}
          latitude={values.latitude}
          altitude={values.altitude}
          disabled={!editable}
          title={values.anchorId ? tx("contentModel.integration.map.field.locationGpsMode") : undefined}
          onChange={onChange}
          invalid={problem === "coordinates"}
        />
        {values.anchorId && <Text as="p" variant="bodyXs" tone="subdued">{tx("contentModel.integration.map.field.locationGpsModeHint")}</Text>}
      </div>
      {problem === "coordinates" && <p role="alert" className="text-xs text-destructive">{tx("contentModel.integration.map.problem.coordinates")}</p>}

      <PlacementFieldGroup title={tx("contentModel.integration.map.field.anchor")} summary={values.anchorId ? mounted?.name || tx("contentModel.integration.map.field.anchorOther") : tx("contentModel.integration.map.field.anchorNone")}>
      <div className="space-y-1">
        <div className="flex items-center gap-1">
          <FieldLabel htmlFor={`${id}-anchor`}>{tx("contentModel.integration.map.field.anchor")}</FieldLabel>
          <InfoTooltip label={tx("contentModel.integration.map.field.anchorHelp")}>{tx("contentModel.integration.map.field.anchorHint")}</InfoTooltip>
        </div>
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <AnchorPicker id={`${id}-anchor`} value={values.anchorId} current={placement.anchor} disabled={!editable || !workspaceId} onChange={(anchorId) => onChange({ anchorId })} />
          </div>
          {values.anchorId && (
            <Button type="button" variant="ghost" size="icon" className="shrink-0" onClick={() => values.anchorId && usePlacementStore.getState().selectAnchor(values.anchorId)}
              aria-label={tx("contentModel.integration.map.field.anchorView")} title={tx("contentModel.integration.map.field.anchorView")}>
              <Crosshair className="size-4" aria-hidden />
            </Button>
          )}
        </div>
        {hidden && <Text as="p" role="status" variant="bodyXs" tone="warning">{tx("contentModel.integration.map.anchors.hiddenNoLocation")}</Text>}
      </div>
      </PlacementFieldGroup>

      {(type === "model" || type === "text") && <PlacementFieldGroup title={tx("contentModel.integration.map.section.display")} invalid={problem === "scale" || problem === "textSize"} summary={type === "model" ? tx("contentModel.integration.map.section.scaleSummary", { scale: values.scale || "1" }) : `${values.textColor || tx("contentModel.integration.map.field.default")} · ${values.textSize || tx("contentModel.integration.map.field.default")}`}>
        <PlacementRenderFields type={type} values={values} editable={editable} problem={problem} onChange={onChange} />
      </PlacementFieldGroup>}

      <PlacementFieldGroup title={tx("contentModel.integration.map.section.tags")} summary={values.tagIds.length ? tags.filter((tag) => values.tagIds.includes(tag.id)).map((tag) => tag.name).join(" · ") || tx("contentModel.integration.map.section.tagCount", { count: values.tagIds.length }) : tx("contentModel.integration.map.section.noTags")}>
        <AssetTagEditor tagIds={values.tagIds} workspaceId={placement.workspace_id} isEditing={editable} onTagIdsChange={(tagIds) => onChange({ tagIds: [...tagIds].sort() })} />
      </PlacementFieldGroup>
    </div>
  );
}
