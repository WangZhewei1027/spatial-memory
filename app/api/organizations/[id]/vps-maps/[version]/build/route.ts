import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { requireUuid } from "@/lib/content-model/input";
import { startMapBuild } from "@/lib/vps/maps.server";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; version: string }> }) {
  const { id, version } = await params;
  return handleActorRoute(request, "/api/organizations/[id]/vps-maps/[version]/build", async (actor) =>
    startMapBuild(actor, requireUuid(id, "organization id"), requireUuid(version, "version"), request.body ? await readJsonBody(request) : {}),
  );
}
