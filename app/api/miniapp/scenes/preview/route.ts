import { errorResponse, json, readJson, requireUuid } from "@/lib/miniapp/request";
import { previewSceneManifest, RuntimeNotFound } from "@/lib/placements/runtime.server";
export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const manifest = await previewSceneManifest(requireUuid(body.scene_id, "scene_id"), requireUuid(body.organization_id, "organization_id"));
    if (manifest.vps && body.supports_vps !== true) return json({error:"请更新小程序以播放空间定位场景"}, 426);
    return json(manifest);
  } catch (error) {
    if (error instanceof RuntimeNotFound) return json({ error: error.message }, 404);
    return errorResponse(error, request);
  }
}
