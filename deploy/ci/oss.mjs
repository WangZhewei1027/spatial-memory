// Read on stdin by Node in the existing production image. Only the temporary
// PUT capabilities go to the runner. Never log curl's configuration.
import OSS from "ali-oss";

async function main() {
  const [method, release, size] = process.argv.slice(2);
  const count = Number(size);
  if (!["GET", "PUT", "DELETE"].includes(method) || !/^\d+-\d+-[0-9a-f]{16}$/.test(release)
    || !Number.isInteger(count) || count < 1 || count > 128) throw new Error("Invalid transfer");

  const client = new OSS({
    bucket: process.env.BACKUP_BUCKET || "spatial-memory-backups",
    region: process.env.OSS_REGION,
    accessKeyId: process.env.ALIBABA_CLOUD_ACCESS_KEY_ID,
    accessKeySecret: process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET,
    secure: true,
    internal: method !== "PUT",
  });
  for (let i = 0; i < count; i++) {
    const part = `part-${String(i).padStart(3, "0")}`;
    const url = await client.signatureUrlV4(method, 1800, {}, `ops/deploy/${release}/${part}`);
    if (!/^https:\/\/[^"\s\\]+$/.test(url)) throw new Error("Unexpected OSS endpoint");
    if (method === "PUT") console.log(`upload-file = "${part}"`);
    console.log(`url = "${url}"`);
    console.log(`output = "${method === "GET" ? part : "/dev/null"}"`);
  }
}

main().catch(() => {
  console.error("Unable to sign release transfer");
  process.exitCode = 1;
});
