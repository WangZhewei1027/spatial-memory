/** Recognition-target association retirement (ADR 0003): hidden content, archived associations, snapshot and repeatable runs on a disposable database. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { Client } from "pg";
import { ANCHOR_ASSOCIATION_MIGRATION, anchorAssociationMigrationReport } from "./db/anchor-associations";

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1"); assert.equal(url.port, "55439");
  assert.equal(url.username, "postgres"); assert.equal(url.pathname, "/postgres");
  const admin = new Client({ connectionString: url.toString() }); await admin.connect();
  const name = `anchor_associations_${randomUUID().replaceAll("-", "")}`;
  let client: Client | undefined;
  const migrate = () => spawnSync(process.execPath, ["--import", "tsx", "scripts/db/migrate.ts"], { env: { ...process.env, DATABASE_URL: url.toString() }, encoding: "utf8" });
  try {
    await admin.query(`create database ${name}`);
    url.pathname = `/${name}`;
    client = new Client({ connectionString: url.toString() }); await client.connect();
    // Build the current schema, then step back over this migration (schema-only on an empty database).
    const built = migrate();
    assert.equal(built.status, 0, built.stdout + built.stderr);
    await client.query("drop table migration_archive.anchor_association_source");
    await client.query("delete from schema_migrations where name=$1", [ANCHOR_ASSOCIATION_MIGRATION]);

    const team = randomUUID();
    await client.query("insert into organization(id,name) values($1,'association fixture')", [team]);
    const map = async (mode: string) => (await client!.query(
      `insert into workspace(organization_id,name,miniapp_config) select $1,$2,jsonb_set(miniapp_config,'{retrieval_mode}',to_jsonb($2::text))
       from (select '{"retrieval_mode":"gps","text_asset_miniapp_style":"dialog_decorated","confetti_enabled":false,"footer_enabled":false}'::jsonb miniapp_config) d returning id`,
      [team, mode])).rows[0].id as string;
    const hybrid = await map("hybrid"), anchorOnly = await map("anchor"), gps = await map("gps");
    const asset = async (fileType: string, label = fileType) => (await client!.query(
      "insert into asset(organization_id,file_type,name,payload) values($1,$2,$3,$4) returning id",
      [team, fileType, label, JSON.stringify({ kind: fileType })])).rows[0].id as string;
    const place = async (workspace: string, assetId: string, status: string, anchorId: string | null = null, label: string | null = null) => (await client!.query(
      `insert into placement(organization_id,workspace_id,asset_id,status,anchor_id,name,location)
       values($1,$2,$3,$4,$5,$6,case when $5::uuid is null then st_setsrid(st_makepoint(121.5,31.2),4326) else null end) returning id`,
      [team, workspace, assetId, status, anchorId, label])).rows[0].id as string;

    const enabled = await asset("anchor", "enabled"), paused = await asset("anchor", "paused"), never = await asset("anchor", "never");
    const image = await asset("image");
    // Associations as ADR 0002 left them: enabled, paused, cancelled, and one with a map-only name and a tag.
    const enabledLink = await place(hybrid, enabled, "active");
    const oldLink = await place(hybrid, enabled, "archived");
    const pausedLink = await place(hybrid, paused, "paused", null, "门店A");
    const cancelledLink = await place(anchorOnly, paused, "archived");
    const gpsLink = await place(gps, paused, "paused");
    const tag = randomUUID();
    await client.query("insert into tag(id,workspace_id,name,color) values($1,$2,'entrance','#123456')", [tag, hybrid]);
    await client.query("insert into placement_tag(placement_id,tag_id,workspace_id) values($1,$2,$3)", [enabledLink, tag, hybrid]);
    // Mounted content: shown today only through an enabled association in a non-GPS map.
    const shown = await place(hybrid, image, "active", enabled);
    const hiddenByPause = await place(hybrid, image, "active", paused);
    const hiddenUnlinked = await place(hybrid, image, "active", never);
    const alreadyPaused = await place(hybrid, image, "paused", paused);
    const direct = await place(hybrid, image, "active");
    const hiddenCancelled = await place(anchorOnly, image, "active", paused);
    const gpsShown = await place(gps, image, "active", paused);

    const report = await anchorAssociationMigrationReport(client);
    assert.deepEqual(new Set(report.paused_content.map((row) => row.placement_id)), new Set([hiddenByPause, hiddenUnlinked, hiddenCancelled]));
    assert.equal(report.paused_content.find((row) => row.placement_id === hiddenByPause)?.association_status, "paused");
    assert.equal(report.paused_content.find((row) => row.placement_id === hiddenUnlinked)?.association_status, "none");
    assert.deepEqual(report.dropped_names.map((row) => [row.placement_id, row.association_name]), [[pausedLink, "门店A"]]);
    assert.deepEqual(report.counts, { associations: 3, tagged_associations: 1, paused_content: 3, dropped_names: 1 });

    for (let attempt = 0; attempt < 2; attempt++) {
      const result = migrate();
      assert.equal(result.status, 0, result.stdout + result.stderr);
    }

    const rows = new Map((await client.query("select id,status,lock_version from placement")).rows.map((row) => [row.id, row]));
    const status = (id: string) => rows.get(id).status as string;
    for (const id of [hiddenByPause, hiddenUnlinked, hiddenCancelled]) {
      assert.equal(status(id), "paused", "content hidden from recognition today stays hidden");
      assert.equal(rows.get(id).lock_version, 2);
    }
    for (const id of [shown, gpsShown, direct]) assert.equal(status(id), "active", "content shown today stays shown");
    assert.equal(rows.get(shown).lock_version, 1);
    assert.equal(status(alreadyPaused), "paused");
    assert.equal(rows.get(alreadyPaused).lock_version, 1);
    for (const id of [enabledLink, pausedLink, gpsLink]) {
      assert.equal(status(id), "archived", "every association is retired");
      assert.equal(rows.get(id).lock_version, 2);
    }
    for (const id of [oldLink, cancelledLink]) assert.equal(rows.get(id).lock_version, 1, "already archived associations are untouched");

    const archive = await client.query("select source_table,source_key,row_data from migration_archive.anchor_association_source");
    const archived = (table: string) => archive.rows.filter((row) => row.source_table === table);
    assert.equal(archived("placement").length, 5);
    assert.equal(archived("placement").find((row) => row.source_key === pausedLink)?.row_data.name, "门店A", "map-only names are kept for review");
    assert.deepEqual(archived("placement_tag").map((row) => row.source_key), [`${enabledLink}:${tag}`]);
    assert.deepEqual(new Set(archived("paused_content").map((row) => row.source_key)), new Set([hiddenByPause, hiddenUnlinked, hiddenCancelled]));
    assert.ok(archived("paused_content").every((row) => row.row_data.status === "active"), "the snapshot holds the status before the upgrade");
    assert.equal((await client.query("select count(*)::int n from placement_tag where placement_id=$1", [enabledLink])).rows[0].n, 1, "tags stay with the archived row");
    assert.equal((await anchorAssociationMigrationReport(client)).counts.associations, 0);
    console.log("PASS anchor association retirement: hidden content paused, GPS maps untouched, associations archived, snapshot and repeatable upgrade");
  } finally {
    await client?.end();
    await admin.query(`drop database if exists ${name} with (force)`);
    await admin.end();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
