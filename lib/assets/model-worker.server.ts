import "server-only";
import { db, sql } from "@/lib/db";
import { ContentError } from "@/lib/content-model/errors";
import type { ModelClaim } from "./model-queue.server";
import { backfillAssetThumbnail, listAssetThumbnailCandidates } from "./thumbnail-backfill.server";

/** Commit the claim before any network I/O. A crashed process spends an
 * attempt and its claim expires. Archived content waits for restoration. */
export async function claimModelThumbnail(): Promise<ModelClaim | undefined> {
  const { rows } = await sql<ModelClaim>`
    update model_thumbnail_job as job
    set attempts = attempts + 1, available_at = now() + interval '10 minutes', last_error = 'lease_expired'
    where job.asset_id = (
      select q.asset_id from model_thumbnail_job q
      join asset a on a.id = q.asset_id
      join organization o on o.id = a.organization_id
      where q.attempts < 3 and q.available_at <= now()
        and a.state = 'active' and o.archived_at is null
      order by q.available_at, q.asset_id limit 1 for update of q skip locked
    )
    returning asset_id, job_id, storage_key, attempts`.execute(db);
  return rows[0];
}

export async function renderClaimedModel(job: ModelClaim) {
  let failure: string | undefined;
  try {
    const [candidate] = await listAssetThumbnailCandidates({ assetId: job.asset_id });
    if (candidate?.type === "model" && candidate.storageKey === job.storage_key) {
      const result = await backfillAssetThumbnail(candidate, job);
      if (result.status === "updated") return; // Deleted atomically with the new cover.
      if (result.status === "skipped" && !["asset_deleted", "primary_changed", "thumbnail_exists", "job_changed"].includes(result.reason))
        failure = result.reason;
    }
  } catch (error) {
    // Never persist raw OSS errors (signed URLs) or user-controlled filenames.
    failure = error instanceof ContentError ? error.code : "processing_failed";
  }

  // Completion and retry must not affect a new primary or a reclaimed lease.
  const current = { asset_id: job.asset_id, job_id: job.job_id, attempts: job.attempts };
  if (failure) {
    const delay = job.attempts === 1 ? 30 : 120;
    await db.updateTable("model_thumbnail_job")
      .set({ last_error: failure, available_at: sql<Date>`now() + ${delay} * interval '1 second'` })
      .where((eb) => eb.and(current)).execute();
    console.warn("[model-thumbnail]", current, failure);
  } else {
    await db.deleteFrom("model_thumbnail_job").where((eb) => eb.and(current)).execute();
  }
}
