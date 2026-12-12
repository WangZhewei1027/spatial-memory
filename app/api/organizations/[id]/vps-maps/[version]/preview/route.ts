import { handleActorRoute } from "@/lib/content-model/http.server";
import { requireUuid } from "@/lib/content-model/input";
import { mapPreview } from "@/lib/vps/maps.server";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; version: string }> }) {
  const { id, version } = await params;
  return handleActorRoute(request, "/api/organizations/[id]/vps-maps/[version]/preview", (actor) =>
    mapPreview(actor, requireUuid(id, "organization id"), requireUuid(version, "version")),
  );
}
