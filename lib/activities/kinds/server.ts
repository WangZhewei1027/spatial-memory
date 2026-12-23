import "server-only";
import type { ActivityRecordDto, ActivityType } from "../contracts";
import { danmakuServer } from "./danmaku.server";
import { forestServer } from "./forest.server";
import { shopCheckinServer } from "./shop-checkin.server";
import type { ActivityKindServer, ActivityRecordRules, KindPointColumns } from "./server-types";

export type { ActivityKindServer, ActivityRecordRules, KindPointColumns, PointRow } from "./server-types";

const kinds: readonly ActivityKindServer[] = [danmakuServer, shopCheckinServer, forestServer];
const byType = new Map<string, ActivityKindServer>(kinds.map(kind => [kind.type, kind]));
const records = kinds.flatMap(kind => kind.record ? [kind.record] : []);

export function serverKind(type: ActivityType): ActivityKindServer {
  const kind = byType.get(type);
  if (!kind) throw new Error(`Unknown activity type: ${type}`);
  return kind;
}

/** For a type read straight from a row, which an older or newer version may have written. */
export const serverKindOf = (type: string): ActivityKindServer | undefined => byType.get(type);

/** Every kind of record the shared record endpoint accepts. */
export const RECORD_KINDS = records.map(rules => rules.kind) as readonly ActivityRecordDto["kind"][];

export function recordRules(kind: ActivityRecordDto["kind"]): ActivityRecordRules {
  return records.find(rules => rules.kind === kind)!;
}

/** The point columns the kinds read to build their own fields. */
export const KIND_POINT_FIELD_COLUMNS = ["forest"] as const;

/** A point of a kind without columns of its own leaves them all empty. */
export const NO_KIND_POINT_COLUMNS: KindPointColumns = { forest: null, starter_id: null, starter_planted_at: null };
