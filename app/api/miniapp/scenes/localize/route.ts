import { allowRequest } from "@/lib/miniapp/rate-limit";
import { clientKey, errorResponse, json } from "@/lib/miniapp/request";
import { ContentError } from "@/lib/content-model/errors";
import { locateScene } from "@/lib/vps/localize.server";

export async function POST(request: Request) {
  try {
    // The worker queues and refuses work by itself. This cap only bounds upload traffic.
    if (!allowRequest("vps:global", 1800, 60_000) || !allowRequest("vps:" + clientKey(request), 90, 60_000))
      return json({ error: "请求过于频繁，请稍后重试" }, 429);
    return json(await locateScene(request));
  } catch (error) {
    if (error instanceof ContentError) return json({ error: error.message }, error.status);
    return errorResponse(error, request);
  }
}
