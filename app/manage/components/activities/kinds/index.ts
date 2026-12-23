import type { ActivityType } from "@/lib/activities/contracts";
import { danmakuEditor } from "./danmaku";
import { forestEditor } from "./forest";
import { shopCheckinEditor } from "./shop-checkin";
import type { ActivityKindEditor } from "./types";

export type { ActivityKindEditor, LocationDraft, PointDraft, Translate } from "./types";

/** In the order the create dialog offers them; the first is its default. */
const editors: readonly ActivityKindEditor[] = [shopCheckinEditor, forestEditor, danmakuEditor];
const byType = new Map<string, ActivityKindEditor>(editors.map(editor => [editor.type, editor]));

export function activityKindEditor(type: ActivityType): ActivityKindEditor {
  const editor = byType.get(type);
  if (!editor) throw new Error(`No editor for activity type: ${type}`);
  return editor;
}

export const activityKindEditors = (): readonly ActivityKindEditor[] => editors;
