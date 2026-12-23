import { NextResponse } from "next/server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { createTag, listTags } from "@/lib/content-model/tags.server";

/** ?workspace_id= for one map collection, or ?organization_id= for all of a team's. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return handleActorRoute(request, "/api/tags", async (actor) =>
    NextResponse.json({ tags: await listTags(actor, { workspaceId: params.get("workspace_id"), organizationId: params.get("organization_id") }) }));
}

/** { name, workspace_id, color? } */
export async function POST(request: Request) {
  return handleActorRoute(request, "/api/tags", async (actor) => NextResponse.json({ tag: await createTag(actor, await readJsonBody(request)) }));
}
