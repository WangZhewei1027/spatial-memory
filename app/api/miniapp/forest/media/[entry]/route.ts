import { mediaResponse, readForestMedia } from "@/lib/activities/forest-media.server";
import { activityFailure } from "@/lib/activities/http.server";
import { requireUuid } from "@/lib/content-model/input";

export async function GET(request: Request, { params }: { params: Promise<{ entry: string }> }) {
  try { return mediaResponse(request, await readForestMedia(requireUuid((await params).entry, "entry"))); }
  catch (error) { return activityFailure(error, request); }
}
