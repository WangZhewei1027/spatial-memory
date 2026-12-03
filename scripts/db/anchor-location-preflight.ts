import { writeFileSync } from "node:fs";
import { Client } from "pg";
import { anchorLocationMigrationReport } from "./anchor-owned-locations";

/** No environment-file loading or mutation. Reports contain private placement coordinates. */
async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--output" || !process.env.DATABASE_URL) {
    throw new Error("Usage: DATABASE_URL=... npx tsx scripts/db/anchor-location-preflight.ts --output /private/path/anchor-locations.json");
  }
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("begin isolation level repeatable read read only");
    const report = await anchorLocationMigrationReport(client);
    await client.query("commit");
    writeFileSync(args[1], JSON.stringify(report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    console.log(`Saved read-only recognition-target location inventory: ${report.counts.targets} targets, ${report.counts.placements} placements, ${report.counts.duplicate_associations} duplicate associations, ${report.conflicts.length} conflicting targets.`);
  } finally { await client.end(); }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Recognition-target location preflight failed"); process.exitCode = 1; });
