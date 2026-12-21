import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { generateModelThumbnail } from "../lib/upload/model-thumbnail.server";
import { modelGlb } from "./test-support/model-thumbnail-fixtures";
import { db } from "../lib/db";
import { claimModelThumbnail, renderClaimedModel } from "../lib/assets/model-worker.server";

async function main() {
  if (process.argv[2] === "--smoke") {
    const png = await generateModelThumbnail(modelGlb());
    if (png.toString("ascii", 1, 4) !== "PNG" || png.readUInt32BE(16) !== 512 || png.readUInt32BE(20) !== 512)
      throw new Error("Invalid thumbnail");
    console.log("[model-thumbnail] 512x512 PNG OK");
    return;
  }
  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stop.abort());
  while (!stop.signal.aborted) {
    // Exit on a wedged browser, network call or database. Compose restarts the
    // worker and the database lease becomes claimable again after ten minutes.
    const watchdog = setTimeout(() => process.exit(1), 8 * 60_000);
    try {
      const job = await claimModelThumbnail();
      await writeFile("/tmp/model-thumbnail-heartbeat", "");
      if (job) await renderClaimedModel(job);
      else await delay(5000, undefined, { signal: stop.signal }).catch(() => {});
    } finally {
      clearTimeout(watchdog);
    }
  }
  await db.destroy();
}

main().catch(() => {
  console.error("[model-thumbnail] worker failed, restarting");
  process.exit(1);
});
