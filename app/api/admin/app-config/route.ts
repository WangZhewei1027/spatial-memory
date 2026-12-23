import { connection } from "next/server";
import { requireSuperAdmin, type Actor } from "@/lib/content-model/access.server";
import { invalid } from "@/lib/content-model/errors";
import { handleActorRoute, readJsonBody } from "@/lib/content-model/http.server";
import { db } from "@/lib/db";
import { ALL_UPLOAD_TYPES } from "@/lib/upload/types";

const PATH = "/api/admin/app-config";
/** File types a new team may upload. The only setting managed here. */
const KEY = "default_allowed_file_types";

async function read(actor: Actor) {
  requireSuperAdmin(actor);
  const row = await db.selectFrom("app_config").select("value").where("key", "=", KEY).executeTakeFirst();
  return row ? { [KEY]: row.value } : {};
}

export async function GET(request: Request) {
  await connection();
  return handleActorRoute(request, PATH, read);
}

/** { key, value } */
export async function PUT(request: Request) {
  return handleActorRoute(request, PATH, async (actor) => {
    requireSuperAdmin(actor);
    const { key, value } = await readJsonBody(request);
    if (key !== KEY) throw invalid("无效的配置键");
    if (!Array.isArray(value) || !value.every((type) => (ALL_UPLOAD_TYPES as string[]).includes(type))) throw invalid("无效的文件类型配置");
    const row = { value: JSON.stringify(value), updated_at: new Date().toISOString() };
    return db.insertInto("app_config").values({ key: KEY, ...row }).onConflict((oc) => oc.column("key").doUpdateSet(row))
      .returning(["key", "value"]).executeTakeFirstOrThrow();
  });
}
