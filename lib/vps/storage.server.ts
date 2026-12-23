import "server-only";
import OSS from "ali-oss";
import { ContentError } from "@/lib/content-model/errors";

/** This bucket is never served through the public media URL builder. */
function privateStore(internal = false) {
  const bucket = process.env.VPS_OSS_BUCKET;
  const region = process.env.OSS_REGION;
  const accessKeyId = process.env.ALIBABA_CLOUD_ACCESS_KEY_ID;
  const accessKeySecret = process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET;
  if (!bucket || bucket === process.env.OSS_BUCKET || !region || !accessKeyId || !accessKeySecret)
    throw new ContentError("INTERNAL", "尚未配置 VPS 私有地图存储", undefined, 503);
  return new OSS({ bucket, region, internal, secure: true, accessKeyId, accessKeySecret, timeout: 15000 });
}

export async function signSourceUpload(prefix: string, size: number) {
  const store = privateStore();
  const { acl } = await store.getBucketACL(process.env.VPS_OSS_BUCKET!).catch(() => {
    throw new ContentError("INTERNAL", "无法读取 VPS 存储桶权限，请检查私有桶和 RAM 配置", undefined, 503);
  });
  if (acl !== "private") throw new ContentError("INTERNAL", "VPS 地图存储桶必须为私有", undefined, 503);
  const uploadHeaders = { "Content-Type": "application/zip", "x-oss-forbid-overwrite": "true" };
  // Fetch sets Content-Length from the File. Sign it without asking the browser to set a forbidden header.
  const uploadUrl = await store.signatureUrlV4(
    "PUT",
    1800,
    { headers: { ...uploadHeaders, "Content-Length": String(size) } },
    prefix + "/source.zip",
    ["content-length"],
  );
  return { uploadUrl, uploadHeaders };
}

export async function versionObjectUrl(
  prefix: string,
  file: "source.zip" | "index.bin" | "points.json" | "points.ply",
  write = false,
) {
  const type = file === "points.json" ? "application/json" : "application/octet-stream";
  const previewRead = !write && (file === "points.json" || file === "points.ply");
  // The editor reads previews. The worker uses everything else, over the free internal network in production.
  return privateStore(!previewRead && process.env.OSS_INTERNAL === "true").signatureUrlV4(
    write ? "PUT" : "GET",
    previewRead ? 300 : 1200,
    write ? { headers: { "Content-Type": type } } : {},
    prefix + "/" + file,
  );
}
