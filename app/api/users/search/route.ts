import { connection } from "next/server";
import { handleActorRoute } from "@/lib/content-model/http.server";
import { searchUsers } from "@/lib/users.server";

/** ?organization_id=&q= for people who can add members to that team. */
export async function GET(request: Request) {
  await connection();
  const params = new URL(request.url).searchParams;
  return handleActorRoute(request, "/api/users/search", (actor) => searchUsers(actor, params.get("organization_id"), params.get("q") ?? ""));
}
