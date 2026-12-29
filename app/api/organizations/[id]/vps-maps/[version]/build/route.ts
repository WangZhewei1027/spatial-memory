import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { requireUuid } from "@/lib/content-model/input";
import { startMapBuild } from "@/lib/vps/maps.server";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; version: string }> }) {
  const { id, version } = await params;
  // Next may wrap even a zero-byte POST in a readable stream. Only part receipts need JSON.
  const hasReceipts = request.body && request.headers.get("content-length") !== "0"
    && request.headers.get("content-type")?.startsWith("application/json");
  return handleActorRoute(request, "/api/organizations/[id]/vps-maps/[version]/build", async (actor) =>
    startMapBuild(actor, requireUuid(id, "organization id"), requireUuid(version, "version"), hasReceipts ? await readJsonBody(request) : {}),
  );
}
