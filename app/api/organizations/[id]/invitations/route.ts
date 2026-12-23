import { NextResponse } from "next/server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { createInvitation, listInvitations, revokeInvitation } from "@/lib/teams.server";

type Context = { params: Promise<{ id: string }> };
const path = (id: string) => `/api/organizations/${id}/invitations`;

export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, path(id), (actor) => listInvitations(actor, id));
}

/** { role?, workspace_id?, expires_at? }; an empty body makes a member link that never expires. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, path(id), async (actor) => {
    const body = request.headers.get("content-type")?.includes("json") ? await readJsonBody(request) : {};
    const invitation = await createInvitation(actor, id, body);
    // Behind the reverse proxy request.url holds an internal address.
    const origin = (process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");
    return { ...invitation, url: `${origin}/invite/${invitation.token}` };
  }, 201);
}

/** ?invitation_id= */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, path(id), async (actor) => {
    await revokeInvitation(actor, id, new URL(request.url).searchParams.get("invitation_id"));
    return NextResponse.json({ success: true });
  });
}
