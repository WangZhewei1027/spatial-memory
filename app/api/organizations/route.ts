import { connection } from "next/server";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { createTeam, listTeams } from "@/lib/teams.server";

const PATH = "/api/organizations";

export async function GET(request: Request) {
  await connection();
  return handleActorRoute(request, PATH, listTeams);
}

/** Super admins only; the creator becomes the owner. */
export async function POST(request: Request) {
  return handleActorRoute(request, PATH, async (actor) => createTeam(actor, await readJsonBody(request)), 201);
}
