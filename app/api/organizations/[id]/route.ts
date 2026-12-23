import { NextResponse } from "next/server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { deleteTeam, getTeam, updateTeam } from "@/lib/teams.server";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, `/api/organizations/${id}`, (actor) => getTeam(actor, id));
}

export async function PUT(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, `/api/organizations/${id}`, async (actor) => updateTeam(actor, id, await readJsonBody(request)));
}

/** 409 with `details.counts` while the team still has content. */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, `/api/organizations/${id}`, async (actor) => {
    await deleteTeam(actor, id);
    return NextResponse.json({ success: true });
  });
}
