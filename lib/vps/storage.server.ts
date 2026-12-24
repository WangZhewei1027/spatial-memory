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

export async function signSourceUpload(prefix: string, size: number, file = "source.zip", type = "application/zip", seconds = 1800) {
  const store = privateStore();
  const { acl } = await store.getBucketACL(process.env.VPS_OSS_BUCKET!).catch(() => {
    throw new ContentError("INTERNAL", "无法读取 VPS 存储桶权限，请检查私有桶和 RAM 配置", undefined, 503);
  });
  if (acl !== "private") throw new ContentError("INTERNAL", "VPS 地图存储桶必须为私有", undefined, 503);
  const uploadHeaders = { "Content-Type": type, "x-oss-forbid-overwrite": "true" };
  // Fetch sets Content-Length from the File. Sign it without asking the browser to set a forbidden header.
  const uploadUrl = await store.signatureUrlV4(
    "PUT",
    seconds,
    { headers: { ...uploadHeaders, "Content-Length": String(size) } },
    prefix + "/" + file,
    ["content-length"],
  );
  return { uploadUrl, uploadHeaders };
}

export type VpsObject =
  | "source.zip" | "index.bin" | "points.json" | "points.ply" | "status.json" | "preview.jpg"
  | `source.${"360" | "mp4" | "mov" | "m4v"}`;

export async function versionObjectUrl(prefix: string, file: VpsObject, write = false, seconds?: number) {
  const type = file.endsWith(".json") ? "application/json" : file === "preview.jpg" ? "image/jpeg" : "application/octet-stream";
  const previewRead = !write && (file === "points.json" || file === "points.ply" || file === "preview.jpg");
  // The editor reads previews. The worker uses everything else, over the free internal network in production.
  return privateStore(!previewRead && process.env.OSS_INTERNAL === "true").signatureUrlV4(
    write ? "PUT" : "GET",
    seconds ?? (previewRead ? 300 : 1200),
    write ? { headers: { "Content-Type": type } } : {},
    prefix + "/" + file,
  );
}

const unreadable = () => new ContentError("INTERNAL", "无法读取 VPS 地图存储，请重试", undefined, 503);

/** The size of an upload that arrived, or null. */
export async function versionObjectSize(prefix: string, file: VpsObject) {
  try {
    const { res } = await privateStore(process.env.OSS_INTERNAL === "true").head(prefix + "/" + file);
    const size = Number((res.headers as Record<string, string>)["content-length"]);
    if (!Number.isSafeInteger(size)) throw unreadable();
    return size;
  } catch (error) {
    if ((error as { status?: number }).status === 404) return null;
    throw unreadable();
  }
}

/** Whether an upload arrived. */
export const versionObjectExists = async (prefix: string, file: VpsObject) => (await versionObjectSize(prefix, file)) !== null;

/** Part of an uploaded file: bytes from start up to, not including, end. */
export async function readVersionRange(prefix: string, file: VpsObject, start: number, end: number) {
  try {
    const { content } = await privateStore(process.env.OSS_INTERNAL === "true").get(prefix + "/" + file, { headers: { Range: `bytes=${start}-${end - 1}` } });
    return new Uint8Array(content as Uint8Array);
  } catch {
    throw unreadable();
  }
}

export async function writeVersionJson(prefix: string, file: "points.json", value: unknown) {
  try {
    await privateStore(process.env.OSS_INTERNAL === "true").put(prefix + "/" + file, Buffer.from(JSON.stringify(value)), { headers: { "Content-Type": "application/json" } });
  } catch {
    throw new ContentError("INTERNAL", "无法写入 VPS 地图存储，请重试", undefined, 503);
  }
}

/** A small JSON object written by the build function, or null while it does not exist yet. */
export async function readVersionJson(prefix: string, file: "status.json"): Promise<unknown> {
  try {
    const { content } = await privateStore().get(prefix + "/" + file);
    return JSON.parse(Buffer.from(content as Uint8Array).toString("utf8"));
  } catch (error) {
    if ((error as { status?: number }).status === 404 || error instanceof SyntaxError) return null;
    throw unreadable();
  }
}
