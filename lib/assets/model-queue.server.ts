import "server-only";
import { randomUUID } from "node:crypto";
import type { Trx } from "@/lib/content-model/tx.server";

type Resource = { role: string; ordinal: number; storage_key: string | null };

/** Runs in the same transaction as the resource write, including duplication.
 * Receipts that were never committed must never trigger rendering. */
export async function syncModelThumbnailJob(trx: Trx, assetId: string, resources: Resource[], newUpload = false) {
  const key = resources.find((row) => row.role === "primary" && row.ordinal === 0)?.storage_key;
  if (!key || resources.some((row) => row.role === "thumbnail")) {
    await trx.deleteFrom("model_thumbnail_job").where("asset_id", "=", assetId).execute();
    return;
  }
  const job = { asset_id: assetId, job_id: randomUUID(), storage_key: key, available_at: new Date(), attempts: 0, last_error: null };
  await trx.insertInto("model_thumbnail_job").values(job)
    .onConflict((oc) => {
      const update = oc.column("asset_id").doUpdateSet(job);
      return newUpload ? update : update.where("model_thumbnail_job.storage_key", "!=", key);
    })
    .execute();
}

export interface ModelClaim {
  asset_id: string;
  job_id: string;
  storage_key: string;
  attempts: number;
}
