import { connection, NextResponse } from "next/server";
import { handleActorRoute } from "@/lib/content-model/http.server";

export async function GET(request: Request) {
  await connection();
  return handleActorRoute(request, "/api/auth/role", async (actor) =>
    NextResponse.json({ userId: actor.userId, role: actor.globalRole }, { headers: { "Cache-Control": "no-store" } }));
}
