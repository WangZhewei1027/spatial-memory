import { connection, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/content-model/access.server";
import { invalid } from "@/lib/content-model/errors";
import { handleActorRoute } from "@/lib/content-model/http.server";
import { queryInt } from "@/lib/content-model/input";
import { db, sql } from "@/lib/db";

const SCOPES = ["client", "api", "server"];
const STATUS_CLASSES = ["zero", "4xx", "5xx"];

/**
 * Super admins only. Filters, pages and aggregates in the `error_log_query`
 * database function → { total, rows, stats }.
 * ?scope=&statusClass=&q=&from=&to=&limit=&offset=, all optional.
 */
export async function GET(request: Request) {
  await connection();
  return handleActorRoute(request, "/api/errors/logs", async (actor) => {
    requireSuperAdmin(actor);
    const params = new URL(request.url).searchParams;
    const oneOf = (name: string, allowed: string[]) => allowed.find((value) => value === params.get(name)) ?? null;
    const date = (name: string) => {
      const value = params.get(name);
      if (value && Number.isNaN(Date.parse(value))) throw invalid("日期无效");
      return value || null;
    };
    const { rows } = await sql<{ v: unknown }>`
      select public.error_log_query(
        ${oneOf("scope", SCOPES)}, ${oneOf("statusClass", STATUS_CLASSES)}, ${params.get("q")?.trim() || null}, ${date("from")}, ${date("to")},
        ${queryInt(params, "limit", 50, 1, 200)}, ${queryInt(params, "offset", 0, 0, 1_000_000)}
      ) as v
    `.execute(db);
    return NextResponse.json(rows[0].v, { headers: { "Cache-Control": "no-store" } });
  });
}
