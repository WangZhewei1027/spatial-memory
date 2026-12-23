import { NextResponse } from "next/server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { addMember, changeMemberRole, listMembers, removeMember } from "@/lib/teams.server";

type Context = { params: Promise<{ id: string }> };
const path = (id: string) => `/api/organizations/${id}/members`;

export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, path(id), (actor) => listMembers(actor, id));
}

/** { user_id, role? } */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, path(id), async (actor) => addMember(actor, id, await readJsonBody(request)), 201);
}

/** { member_id, role } */
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, path(id), async (actor) => changeMemberRole(actor, id, await readJsonBody(request)));
}

/** ?member_id= */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, path(id), async (actor) => {
    await removeMember(actor, id, new URL(request.url).searchParams.get("member_id"));
    return NextResponse.json({ success: true });
  });
}
