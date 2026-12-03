import { writeFileSync } from "node:fs";
import { Client } from "pg";
import { anchorAssociationMigrationReport } from "./anchor-associations";

/** No environment-file loading or mutation. Lists what the ADR 0003 upgrade pauses and drops. */
async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--output" || !process.env.DATABASE_URL) {
    throw new Error("Usage: DATABASE_URL=... npx tsx scripts/db/anchor-association-preflight.ts --output /private/path/anchor-associations.json");
  }
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("begin isolation level repeatable read read only");
    const report = await anchorAssociationMigrationReport(client);
    await client.query("commit");
    writeFileSync(args[1], JSON.stringify(report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    const { counts } = report;
    console.log(`Saved read-only recognition-target association inventory: ${counts.associations} associations (${counts.tagged_associations} tagged), ${counts.dropped_names} map-only names, ${counts.paused_content} content placements to pause.`);
  } finally { await client.end(); }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Recognition-target association preflight failed"); process.exitCode = 1; });
