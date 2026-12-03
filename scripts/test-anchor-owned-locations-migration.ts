/** Recognition-target location upgrade (ADR 0002): conflicts, data moves, snapshot and repeatable runs on a disposable database. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { Client } from "pg";
import { ANCHOR_LOCATION_MIGRATION, anchorLocationMigrationReport } from "./db/anchor-owned-locations";

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1"); assert.equal(url.port, "55439");
  assert.equal(url.username, "postgres"); assert.equal(url.pathname, "/postgres");
  const admin = new Client({ connectionString: url.toString() }); await admin.connect();
  const name = `anchor_locations_${randomUUID().replaceAll("-", "")}`;
  let client: Client | undefined;
  const migrate = () => spawnSync(process.execPath, ["--import", "tsx", "scripts/db/migrate.ts"], { env: { ...process.env, DATABASE_URL: url.toString() }, encoding: "utf8" });
  try {
    await admin.query(`create database ${name}`);
    url.pathname = `/${name}`;
    client = new Client({ connectionString: url.toString() }); await client.connect();
    // Build the current schema, then step back over this migration (schema-only on an empty database).
    const built = migrate();
    assert.equal(built.status, 0, built.stdout + built.stderr);
    await client.query("alter table asset drop column location");
    await client.query("drop table migration_archive.anchor_location_source");
    await client.query("delete from schema_migrations where name=$1", [ANCHOR_LOCATION_MIGRATION]);

    const team = randomUUID(), mapA = randomUUID(), mapB = randomUUID();
    await client.query("insert into organization(id,name) values($1,'anchor fixture')", [team]);
    for (const map of [mapA, mapB]) await client.query("insert into workspace(id,organization_id,name) values($1,$2,'map')", [map, team]);
    const asset = async (fileType: string) => (await client!.query(
      "insert into asset(organization_id,file_type,name,payload,updated_at) values($1,$2,$2,$3,'2026-01-01T00:00:00Z') returning id",
      [team, fileType, JSON.stringify({ kind: fileType })])).rows[0].id as string;
    const place = async (assetId: string, workspace: string, status: string, point: [number, number] | null, updatedAt: string, anchorId: string | null = null) => (await client!.query(
      `insert into placement(organization_id,workspace_id,asset_id,status,location,altitude,anchor_id,updated_at)
       values($1,$2,$3,$4,case when $5::float8 is null then null else st_setsrid(st_makepoint($5,$6),4326) end,case when $5::float8 is null then null else 7 end,$7,$8) returning id`,
      [team, workspace, assetId, status, point?.[0] ?? null, point?.[1] ?? null, anchorId, updatedAt])).rows[0].id as string;

    // Two maps agree within a few meters; the more recent active placement wins.
    const agreed = await asset("anchor");
    const agreedA = await place(agreed, mapA, "active", [121.5, 31.2], "2026-02-01T00:00:00Z");
    const agreedB = await place(agreed, mapB, "paused", [121.50003, 31.2], "2026-03-01T00:00:00Z");
    // Never located: associations stay, the target is incomplete.
    const unlocated = await asset("anchor");
    const unlocatedA = await place(unlocated, mapA, "draft", null, "2026-02-01T00:00:00Z");
    // Three placements in one map collapse to one association, keeping the active one.
    const duplicated = await asset("anchor");
    const dupPaused = await place(duplicated, mapA, "paused", [120, 30], "2026-04-01T00:00:00Z");
    const dupActive = await place(duplicated, mapA, "active", [120, 30], "2026-02-01T00:00:00Z");
    const dupOld = await place(duplicated, mapA, "active", [120, 30], "2026-01-15T00:00:00Z");
    // Only archived placements: the most recent archived spot is kept.
    const retired = await asset("anchor");
    await place(retired, mapA, "archived", [100, 20], "2026-01-01T00:00:00Z");
    await place(retired, mapB, "archived", [101, 21], "2026-05-01T00:00:00Z");
    // Spots 500 m apart need a team decision.
    const split = await asset("anchor");
    await place(split, mapA, "active", [121, 31], "2026-02-01T00:00:00Z");
    const splitB = await place(split, mapB, "active", [121.005, 31.002], "2026-02-01T00:00:00Z");
    // Mounted content keeps its own GPS position.
    const content = await place(await asset("image"), mapA, "active", [121.5, 31.2], "2026-02-01T00:00:00Z", agreed);
    const placementCount = 11;

    const report = await anchorLocationMigrationReport(client);
    assert.deepEqual(report.conflicts.map((row) => row.anchor_id), [split]);
    assert.equal(report.counts.duplicate_associations, 2);
    const migration = readFileSync(`db/migrations/${ANCHOR_LOCATION_MIGRATION}`, "utf8");
    await client.query("begin");
    await assert.rejects(client.query(migration), (error: unknown) => error instanceof Error && error.message.includes("1 targets have placements more than 20 m apart"));
    await client.query("rollback");
    const blocked = migrate();
    assert.notEqual(blocked.status, 0, "the migrator stops on conflicts");
    assert.match(blocked.stderr, /anchor-location-preflight/);
    assert.equal((await client.query("select to_regclass('migration_archive.anchor_location_source') name")).rows[0].name, null, "a blocked upgrade changes nothing");

    // The team keeps one spot: archiving the far placement resolves the conflict.
    await client.query("update placement set status='archived' where id=$1", [splitB]);
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = migrate();
      assert.equal(result.status, 0, result.stdout + result.stderr);
    }

    const location = async (id: string) => (await client!.query("select st_x(location) longitude,st_y(location) latitude,updated_at from asset where id=$1", [id])).rows[0];
    assert.deepEqual({ ...(await location(agreed)), updated_at: undefined }, { longitude: 121.5, latitude: 31.2, updated_at: undefined });
    assert.equal((await location(agreed)).updated_at.toISOString(), "2026-01-01T00:00:00.000Z", "reference versions stay valid");
    assert.equal((await location(unlocated)).longitude, null);
    assert.equal((await location(duplicated)).longitude, 120);
    assert.equal((await location(retired)).longitude, 101);
    assert.equal((await location(split)).longitude, 121);

    const placements = new Map((await client.query("select id,status,location,altitude,lock_version from placement")).rows.map((row) => [row.id, row]));
    for (const id of [agreedA, agreedB, unlocatedA, dupActive]) {
      assert.equal(placements.get(id).location, null);
      assert.equal(placements.get(id).altitude, null);
    }
    assert.deepEqual([agreedA, agreedB, unlocatedA].map((id) => placements.get(id).status), ["active", "paused", "draft"], "associations keep their IDs and statuses");
    assert.deepEqual([dupActive, dupPaused, dupOld].map((id) => placements.get(id).status), ["active", "archived", "archived"]);
    assert.equal(placements.get(dupPaused).lock_version, 3, "archived duplicates and cleared coordinates each bump the lock");
    assert.notEqual(placements.get(content).location, null, "mounted content keeps its GPS position");
    assert.equal(placements.get(content).altitude, 7);

    const archive = await client.query("select source_key,row_data from migration_archive.anchor_location_source where source_table='placement'");
    assert.equal(archive.rowCount, placementCount - 1);
    const archivedA = archive.rows.find((row) => row.source_key === agreedA)?.row_data;
    assert.equal(archivedA?.status, "active");
    assert.equal(archivedA?.altitude, 7);
    assert.ok(archivedA?.location, "the source coordinate is kept for review and rollback");

    await client.query("update asset set location=st_setsrid(st_makepoint(121.6,31.2),4326),lock_version=lock_version+1 where id=$1", [agreed]);
    assert.equal((await location(agreed)).updated_at.toISOString(), "2026-01-01T00:00:00.000Z", "moving a target keeps updated_at");
    await client.query("update asset set name='renamed' where id=$1", [agreed]);
    assert.notEqual((await location(agreed)).updated_at.toISOString(), "2026-01-01T00:00:00.000Z", "other edits still refresh updated_at");
    await assert.rejects(client.query("update asset set location=st_setsrid(st_makepoint(1,2),4326) where file_type='image'"), /asset_location_anchor/);
    await assert.rejects(client.query("update asset set location=st_setsrid(st_makepoint(200,2),4326) where id=$1", [agreed]), /asset_location_valid/);
    console.log("PASS anchor-owned locations migration: conflicts, chosen spots, single associations, cleared coordinates, snapshot and repeatable upgrade");
  } finally {
    await client?.end();
    await admin.query(`drop database if exists ${name} with (force)`);
    await admin.end();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
