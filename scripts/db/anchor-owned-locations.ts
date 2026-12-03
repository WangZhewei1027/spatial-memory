import { readFileSync } from "node:fs";
import type { Client } from "pg";

export const ANCHOR_LOCATION_MIGRATION = "20261203000000_anchor_owned_locations.sql";

export interface AnchorLocationConflict {
  organization_id: string;
  anchor_id: string;
  max_distance_meters: string;
  sources: unknown;
}

/** The audit and the SQL upgrade use exactly the same conflict query. */
export async function anchorLocationMigrationReport(client: Client) {
  const source = readFileSync(new URL(`../../db/migrations/${ANCHOR_LOCATION_MIGRATION}`, import.meta.url), "utf8");
  const query = source.split("-- BEGIN ANCHOR LOCATION CONFLICT QUERY\n")[1]?.split("-- END ANCHOR LOCATION CONFLICT QUERY")[0];
  if (!query) throw new Error("Recognition-target location migration conflict query is missing");
  const conflicts = (await client.query<AnchorLocationConflict>(query)).rows;
  const counts = (await client.query<{ targets: number; placements: number; located_placements: number; duplicate_associations: number }>(`
    select (select count(*)::int from asset where file_type='anchor') targets,
      (select count(*)::int from placement p join asset a on a.id=p.asset_id where a.file_type='anchor') placements,
      (select count(*)::int from placement p join asset a on a.id=p.asset_id where a.file_type='anchor' and p.location is not null) located_placements,
      (select coalesce(sum(n-1),0)::int from (
        select count(*) n from placement p join asset a on a.id=p.asset_id
        where a.file_type='anchor' and p.status<>'archived' group by p.workspace_id,p.asset_id having count(*)>1) d) duplicate_associations
  `)).rows[0];
  return { format: "anchor-owned-locations-audit-v1", counts, conflicts };
}

/** Called in the migrator's transaction; the SQL also validates direct execution. */
export async function prepareAnchorOwnedLocationsMigration(client: Client): Promise<void> {
  await client.query("lock table asset, placement in access exclusive mode");
  const report = await anchorLocationMigrationReport(client);
  if (report.conflicts.length) {
    const examples = report.conflicts.slice(0, 10).map((row) => `anchor=${row.anchor_id} spread=${row.max_distance_meters}m`);
    throw new Error(`Recognition-target locations migration blocked: ${report.conflicts.length} targets have placements more than 20 m apart (${examples.join("; ")}). Run scripts/db/anchor-location-preflight.ts --output /private/path/anchor-locations.json`);
  }
}
