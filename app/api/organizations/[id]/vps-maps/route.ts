import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { requireUuid } from "@/lib/content-model/input";
import { listMapLibrary, listMaps, startMapUpload } from "@/lib/vps/maps.server";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  // The scene editor and the CLI choose among finished maps. The map page also follows unfinished ones.
  const library = new URL(request.url).searchParams.get("view") === "library";
  return handleActorRoute(request, "/api/organizations/[id]/vps-maps", (actor): Promise<unknown> =>
    (library ? listMapLibrary : listMaps)(actor, requireUuid(id, "organization id")),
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
