import { connection } from "next/server";
import { handleActorRoute } from "@/lib/content-model/http.server";
import { listAllTeams } from "@/lib/teams.server";

/** Super admins only: every team with its members. */
export async function GET(request: Request) {
  await connection();
  return handleActorRoute(request, "/api/admin/organizations", listAllTeams);
}
