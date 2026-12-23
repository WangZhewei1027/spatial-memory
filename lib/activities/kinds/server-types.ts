/** The rules of one kind of activity that need the database. See `types.ts` for the rest. */
import type { RawBuilder, Selectable } from "kysely";
import type { Trx } from "@/lib/content-model/tx.server";
import type { DB } from "@/lib/db";
import type { ActivityConfig, ActivityLocation, ActivityPointDto, ActivityPointInput, ActivityRecordDto, ActivityType } from "../contracts";
import type { PublicPlacement, RecordReceipt, Submission } from "../public.server";

export type PointRow = Selectable<DB["activity_point"]>;
export interface ActivityArea { location: ActivityLocation | null; radius_meters: number | null }

/** Columns of a point that belong to one kind. They stay empty for every other kind. */
export interface KindPointColumns {
  forest: string | null;
  starter_id: string | RawBuilder<string> | null;
  starter_planted_at: Date | null;
}

/** The records visitors send to a kind through the shared record endpoint. */
export interface ActivityRecordRules {
  kind: ActivityRecordDto["kind"];
  /** Refuses a request body this kind of record does not allow. */
  checkBody(body: Record<string, unknown>, pointId: string | null): void;
  /** Reads the text of the record, if the kind has any. */
  content(body: Record<string, unknown>): string | null;
  /** Refuses a submission the activity's settings do not allow. */
  check?(input: Submission, config: ActivityConfig): void;
  /** Checks that need the database. An earlier record that already answers the submission is returned as is. */
  accept?(trx: Trx, placement: PublicPlacement, input: Submission, config: ActivityConfig): Promise<RecordReceipt | null>;
  /** What the visitor gets back on top of the receipt. */
  reply?(input: Submission): Record<string, unknown>;
}

export interface ActivityKindServer {
  type: ActivityType;
  /** Refuses a point the kind does not allow; `old` is the row it replaces. */
  checkPoint?(point: ActivityPointInput, old: PointRow | undefined): void;
  /** The kind's own columns of a saved point. */
  pointColumns?(point: ActivityPointInput, old: PointRow | undefined): KindPointColumns;
  /** The kind's own columns of a copied point. */
  copyPoint?(point: PointRow): KindPointColumns;
  /** The kind's own fields of a stored point, as editors and visitors receive them. */
  pointFields?(row: Pick<PointRow, "forest">): Partial<ActivityPointDto>;
  /** Checks the whole activity once its points are saved, in the same transaction. */
  validate?(trx: Trx, activityId: string, area: ActivityArea): Promise<void>;
  /** The settings a copy of the activity starts with. */
  copyConfig?(stored: unknown): unknown;
  record?: ActivityRecordRules;
}
