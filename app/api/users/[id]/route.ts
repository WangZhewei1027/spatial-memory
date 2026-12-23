import { NextResponse } from "next/server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { changeUserRole, deleteUser } from "@/lib/users.server";

type Context = { params: Promise<{ id: string }> };

/** Super admins only: { role } */
export async function PUT(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, `/api/users/${id}`, async (actor) => changeUserRole(actor, id, await readJsonBody(request)));
}

/** Super admins only; the deletion preview lists what goes with the account. */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, `/api/users/${id}`, async (actor) =>
    NextResponse.json({ success: true, summary: await deleteUser(actor, id) }));
}
