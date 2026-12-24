import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { requireUuid } from "@/lib/content-model/input";
import { getMapRecord, updateMap } from "@/lib/vps/maps.server";

type Context = { params: Promise<{ id: string; version: string }> };
export async function GET(request: Request, { params }: Context) {
  const { id, version } = await params;
  return handleActorRoute(request, "/api/organizations/[id]/vps-maps/[version]", (actor) =>
    getMapRecord(actor, requireUuid(id, "organization id"), requireUuid(version, "version")),
  );
}
export async function PATCH(request: Request, { params }: Context) {
  const { id, version } = await params;
  return handleActorRoute(request, "/api/organizations/[id]/vps-maps/[version]", async (actor) =>
    updateMap(actor, requireUuid(id, "organization id"), requireUuid(version, "version"), await readJsonBody(request)),
  );
}
