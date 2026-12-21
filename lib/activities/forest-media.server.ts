import "server-only";
import { notFound } from "@/lib/content-model/errors";
import { contentTransaction } from "@/lib/content-model/tx.server";
import type { Actor } from "@/lib/content-model/access.server";
import { activityAccess, locationOf } from "./service.server";
import { lockPublicPlacement } from "./runtime.server";
import { directTreeZone, forestSites } from "./forest-state.server";

// Only historical messages can have an attachment. Keep their visibility and opening-time checks.
export async function readForestMedia(id: string, manager?: { actor: Actor; activityId: string }) {
  return contentTransaction(async trx => {
    const row = await trx.selectFrom("forest_entry").where("id", "=", id).where("kind", "=", "leaf")
      .select(["activity_id", "placement_id", "point_id", "tree_id"]).executeTakeFirst();
    if (!row) throw notFound();
    if (manager) {
      if (row.activity_id !== manager.activityId) throw notFound();
      await activityAccess(trx, manager.actor, manager.activityId);
    } else {
      const placement = await lockPublicPlacement(trx, row.placement_id);
      if (placement.type !== "forest") throw notFound();
      const sites = await forestSites(trx, row.activity_id);
      const site = sites.find(p => p.id === row.point_id);
      if (!row.tree_id || (row.point_id && (!site || site.zone === "forbid"))) throw notFound();
      if (!(site?.starter && site.starterId === row.tree_id)) {
        const tree = await trx.selectFrom("forest_entry").select(["point_id", "latitude", "longitude"]).where("id", "=", row.tree_id)
          .where("kind", "=", "tree").where("placement_id", "=", row.placement_id)
          .where("status", "=", "visible").forShare().executeTakeFirst();
        if (!tree || tree.point_id !== row.point_id) throw notFound();
        if (!row.point_id) {
          const location = locationOf(tree);
          if (!location || !directTreeZone(location, sites, { center: locationOf(placement), radius: placement.radius_meters })) throw notFound();
        }
      }
    }
    const entry = await trx.selectFrom("forest_entry").select(["media_mime", "media", "open_at", "status"])
      .where("id", "=", id).forShare().executeTakeFirst();
    if (!entry?.media || !entry.media_mime || (entry.open_at && entry.open_at > new Date()) ||
      (!manager && entry.status !== "visible")) throw notFound();
    return { mime: entry.media_mime, bytes: entry.media };
  });
}

export function mediaResponse(request: Request, attachment: { mime: string; bytes: Buffer }) {
  const total = attachment.bytes.length;
  const headers = new Headers({ "Content-Type": attachment.mime, "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store", "Accept-Ranges": "bytes" });
  const range = request.headers.get("range");
  let start = 0, end = total - 1;
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (match) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    }
    if (!match || start > end) {
      headers.set("Content-Range", "bytes */" + total);
      return new Response(null, { status: 416, headers });
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
  }
  headers.set("Content-Length", String(end - start + 1));
  return new Response(new Uint8Array(attachment.bytes.subarray(start, end + 1)), { status: range ? 206 : 200, headers });
}
