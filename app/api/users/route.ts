import { connection } from "next/server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { createUser, listUsers } from "@/lib/users.server";

/** Super admins only. */
export async function GET(request: Request) {
  await connection();
  return handleActorRoute(request, "/api/users", listUsers);
}

/** { email, password, name?, role? } */
export async function POST(request: Request) {
  return handleActorRoute(request, "/api/users", async (actor) => createUser(actor, await readJsonBody(request)));
}
