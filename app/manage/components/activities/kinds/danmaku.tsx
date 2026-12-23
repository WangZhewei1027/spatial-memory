"use client";

import { MessageSquare } from "lucide-react";
import { DEFAULT_DANMAKU_MAX_LENGTH } from "@/lib/activities/defaults";
import { ActivityRecords } from "../ActivityRecords";
import { numberRule } from "./number-rule";
import type { ActivityKindEditor } from "./types";

export const danmakuEditor: ActivityKindEditor = {
  type: "danmaku",
  icon: MessageSquare,
  area: true,
  rules: numberRule({ field: "maxLength", label: "activities.maxLength", max: 500, integer: true, fallback: DEFAULT_DANMAKU_MAX_LENGTH }),
  Records: ActivityRecords,
};
