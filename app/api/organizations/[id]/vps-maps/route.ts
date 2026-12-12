import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { requireUuid } from "@/lib/content-model/input";
import { listMaps, startMapUpload } from "@/lib/vps/maps.server";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, "/api/organizations/[id]/vps-maps", (actor) =>
    listMaps(actor, requireUuid(id, "organization id")),
  );
}
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(
    request,
    "/api/organizations/[id]/vps-maps",
    async (actor) => startMapUpload(actor, requireUuid(id, "organization id"), await readJsonBody(request)),
    201,
  );
}
