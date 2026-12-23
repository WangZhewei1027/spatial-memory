import { NextResponse } from "next/server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { deleteTag, updateTag } from "@/lib/content-model/tags.server";

type Context = { params: Promise<{ id: string }> };

/** { name?, color? } */
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, `/api/tags/${id}`, async (actor) => NextResponse.json({ tag: await updateTag(actor, id, await readJsonBody(request)) }));
}

export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  return handleActorRoute(request, `/api/tags/${id}`, async (actor) => {
    await deleteTag(actor, id);
    return NextResponse.json({ success: true });
  });
}
