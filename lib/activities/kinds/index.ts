import type { ActivityType } from "../contracts";
import { danmaku } from "./danmaku";
import { forest } from "./forest";
import { shopCheckin } from "./shop-checkin";
import type { ActivityKind } from "./types";

export type { ActivityKind, ActivityPointRules } from "./types";

const kinds: readonly ActivityKind[] = [shopCheckin, danmaku, forest];
const byType = new Map<string, ActivityKind>(kinds.map(kind => [kind.type, kind]));

/** Every type an activity can have, in the order editors list them. */
export const ACTIVITY_TYPES = kinds.map(kind => kind.type) as readonly ActivityType[];

export function activityKind(type: ActivityType): ActivityKind {
  const kind = byType.get(type);
  if (!kind) throw new Error(`Unknown activity type: ${type}`);
  return kind;
}

export const activityKinds = (): readonly ActivityKind[] => kinds;

/** Types a public client cannot read, given the query flags it set to 1. */
export function typesHiddenFrom(clientFlags: Iterable<string>): ActivityType[] {
  const sent = new Set(clientFlags);
  return kinds.filter(kind => kind.clientFlag && !sent.has(kind.clientFlag)).map(kind => kind.type);
}
