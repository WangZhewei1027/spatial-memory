import { readFileSync } from "node:fs";
import type { Client } from "pg";

export const ANCHOR_ASSOCIATION_MIGRATION = "20261203120000_mount_team_recognition_targets.sql";

export interface HiddenMountedContent {
  organization_id: string;
  workspace_id: string;
  placement_id: string;
  anchor_id: string;
  association_status: string;
}

/** The report and the SQL upgrade select the content to pause with exactly the same query. */
export async function anchorAssociationMigrationReport(client: Client) {
  const source = readFileSync(new URL(`../../db/migrations/${ANCHOR_ASSOCIATION_MIGRATION}`, import.meta.url), "utf8");
  const query = source.split("-- BEGIN HIDDEN MOUNTED CONTENT QUERY\n")[1]?.split("-- END HIDDEN MOUNTED CONTENT QUERY")[0];
  if (!query) throw new Error("Recognition-target association migration content query is missing");
  const paused_content = (await client.query<HiddenMountedContent>(`${query} order by workspace_id,placement_id`)).rows;
  const dropped_names = (await client.query<{ workspace_id: string; placement_id: string; anchor_id: string; association_name: string; target_name: string | null }>(`
    select p.workspace_id,p.id placement_id,a.id anchor_id,p.name association_name,a.name target_name
    from placement p join asset a on a.id=p.asset_id
    where a.file_type='anchor' and p.status<>'archived' and p.name is not null and p.name is distinct from a.name
    order by p.workspace_id,p.id`)).rows;
  const counts = (await client.query<{ associations: number; tagged_associations: number }>(`
    select count(*)::int associations,count(*) filter (where exists(select 1 from placement_tag t where t.placement_id=p.id))::int tagged_associations
    from placement p join asset a on a.id=p.asset_id where a.file_type='anchor' and p.status<>'archived'`)).rows[0];
  return { format: "anchor-associations-audit-v1", counts: { ...counts, paused_content: paused_content.length, dropped_names: dropped_names.length }, paused_content, dropped_names };
}
