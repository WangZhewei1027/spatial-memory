import { handleActorRoute } from "@/lib/content-model/http.server";
import { previewUserDeletion } from "@/lib/users.server";

/** Super admins only: what deleting this account does to each of its teams. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handleActorRoute(request, `/api/users/${id}/deletion-preview`, (actor) => previewUserDeletion(actor, id));
}
