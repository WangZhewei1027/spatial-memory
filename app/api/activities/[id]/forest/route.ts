import { forestRecords, moderateForest } from "@/lib/activities/forest-management.server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { requireUuid } from "@/lib/content-model/input";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, `/api/activities/${id}/forest`,
    actor => forestRecords(actor, requireUuid(id, "id")));
}
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, `/api/activities/${id}/forest`,
    async actor => moderateForest(actor, requireUuid(id, "id"), await readJsonBody(request)));
}
