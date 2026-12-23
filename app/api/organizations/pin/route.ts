import { NextResponse } from "next/server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { pinTeam } from "@/lib/teams.server";

/** Personal preference: { organizationId, pinned } */
export async function POST(request: Request) {
  return handleActorRoute(request, "/api/organizations/pin", async (actor) => {
    await pinTeam(actor, await readJsonBody(request));
    return NextResponse.json({ success: true });
  });
}
