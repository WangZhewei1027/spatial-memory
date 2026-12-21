import { mediaResponse, readForestMedia } from "@/lib/activities/forest-media.server";
import { handleActorRoute } from "@/lib/content-model/http.server";
import { requireUuid } from "@/lib/content-model/input";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; entry: string }> }) {
  const { id, entry } = await params;
  return handleActorRoute(request, `/api/activities/${id}/forest/media/${entry}`, async actor =>
    mediaResponse(request, await readForestMedia(requireUuid(entry, "entry"), { actor, activityId: requireUuid(id, "id") })));
}
