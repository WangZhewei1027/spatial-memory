"use client";

import { MapPin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ActivityImagePicker } from "../ActivityImagePicker";
import { ActivityRecords } from "../ActivityRecords";
import { numberRule } from "./number-rule";
import type { ActivityKindEditor, ActivityPointsEditor } from "./types";

const points: ActivityPointsEditor<null> = {
  labels: "activities",
  tab: "activities.editorTabs.point",
  details: "activities.pointDetails",
  draft: () => null,
  /** A point shows a picture, and gives another as the reward for checking in. */
  Fields: function ShopPointFields({ organizationId, point, disabled, onChange }) {
    const { t } = useTranslation();
    return <div className="space-y-4 border-t pt-4">
      <ActivityImagePicker organizationId={organizationId} label={t("activities.pointImage")} disabled={disabled} value={point.image} onChange={(image) => onChange({ image })} />
      <ActivityImagePicker organizationId={organizationId} label={t("activities.rewardImage")} disabled={disabled} value={point.reward} onChange={(reward) => onChange({ reward })} />
    </div>;
  },
};

export const shopCheckinEditor: ActivityKindEditor = {
  type: "shop_checkin",
  icon: MapPin,
  area: false,
  rules: numberRule({ field: "checkinRadiusMeters", label: "activities.checkinRadius", max: 1000, fallback: 50 }),
  points,
  Records: ActivityRecords,
};
