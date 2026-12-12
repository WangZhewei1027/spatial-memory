import { handleActorRoute } from "@/lib/content-model/http.server";
import { requireUuid } from "@/lib/content-model/input";
import { completeMapUpload } from "@/lib/vps/maps.server";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; version: string }> }) {
  const { id, version } = await params;
  return handleActorRoute(request, "/api/organizations/[id]/vps-maps/[version]/complete", (actor) =>
    completeMapUpload(actor, requireUuid(id, "organization id"), requireUuid(version, "version")),
  );
}
