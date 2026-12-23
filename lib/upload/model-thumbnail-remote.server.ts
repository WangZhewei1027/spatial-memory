import "server-only";
import { ContentError } from "@/lib/content-model/errors";
import { generateModelThumbnail } from "./model-thumbnail.server";

// Longer than the function's own 120 s limit, so its answer always arrives first.
const REQUEST_TIMEOUT_MS = 130_000;

/** Render on the function from deploy/model-thumbnail when configured, otherwise in this process. */
export async function createModelThumbnail(buffer: Buffer): Promise<Buffer> {
  const endpoint = process.env.MODEL_THUMBNAIL_URL, token = process.env.MODEL_THUMBNAIL_TOKEN;
  if (!endpoint && !token) return generateModelThumbnail(buffer);
  const unavailable = () => new ContentError("INTERNAL", "模型缩略图服务暂不可用，请稍后重试", undefined, 503);
  if (!endpoint || !token) throw unavailable();

  let response: Response, output: Buffer;
  try {
    response = await fetch(new URL("/render", endpoint), {
      method: "POST", body: new Uint8Array(buffer), redirect: "error",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    output = Buffer.from(await response.arrayBuffer());
  } catch {
    console.warn("[model-thumbnail] function unreachable");
    throw unavailable();
  }
  if (response.ok && output.toString("latin1", 1, 4) === "PNG") return output;

  // The function keeps no logs. Its request ID finds the call in the Function Compute console.
  console.warn("[model-thumbnail] function failed", response.status, response.headers.get("x-fc-request-id"), output.toString("utf8", 0, 300));
  if (response.status === 422) throw new ContentError("VALIDATION_FAILED", "模型无法生成缩略图，请检查模型、纹理及压缩格式");
  throw unavailable();
}
