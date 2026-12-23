import { connection } from "next/server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { getProfile, renameSelf } from "@/lib/users.server";

export async function GET(request: Request) {
  await connection();
  return handleActorRoute(request, "/api/users/me", getProfile);
}

/** { name } */
export async function PATCH(request: Request) {
  return handleActorRoute(request, "/api/users/me", async (actor) => renameSelf(actor, await readJsonBody(request)));
}
