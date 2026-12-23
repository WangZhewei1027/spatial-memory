import { connection } from "next/server";
import { handleActorRoute } from "@/lib/content-model/http.server";
import { resolveUsers } from "@/lib/users.server";

/** ?ids=a,b,c → names of teammates; ids outside the caller's teams are left out. */
export async function GET(request: Request) {
  await connection();
  const ids = (new URL(request.url).searchParams.get("ids") ?? "").split(",").map((id) => id.trim());
  return handleActorRoute(request, "/api/users/by-ids", (actor) => resolveUsers(actor, ids));
}
