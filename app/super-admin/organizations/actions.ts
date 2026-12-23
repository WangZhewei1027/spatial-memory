"use server";

import { db } from "@/lib/db";
import { loadActor, requireSuperAdmin } from "@/lib/content-model/access.server";
import { ContentError } from "@/lib/content-model/errors";
import { requireSessionUserId } from "@/lib/content-model/http.server";
import { logError } from "@/lib/log-error";
import { updateTeam } from "@/lib/teams.server";
import { purgeOrganizations } from "@/lib/user-deletion.server";
import { revalidatePath } from "next/cache";

import type { OrgConfig } from "./types";

interface UpdateOrgPayload {
  name?: string;
  description?: string | null;
  map_center?: { lat: number; lng: number } | null;
  allowed_file_types?: string[] | null;
  config?: OrgConfig;
}

/** Known problems keep their message; anything else is logged, not shown. */
async function explain(error: unknown): Promise<string> {
  if (error instanceof ContentError) return error.message;
  await logError({ method: "ACTION", path: "/super-admin/organizations", status: 500, error });
  return "操作失败";
}

async function currentSuperAdmin() {
  const actor = await loadActor(db, await requireSessionUserId());
  requireSuperAdmin(actor);
  return actor;
}

export async function updateOrganization(
  id: string,
  payload: UpdateOrgPayload,
): Promise<{ error?: string }> {
  try {
    await updateTeam(await currentSuperAdmin(), id, { ...payload });
    revalidatePath("/super-admin/organizations");
    return {};
  } catch (err) {
    return { error: await explain(err) };
  }
}

export async function deleteOrganization(
  id: string,
): Promise<{ error?: string }> {
  try {
    await currentSuperAdmin();
    // 直接 delete organization 会被 workspace 的 NO ACTION 外键挡住；
    // 走完整清理器：先按引用计数删存储文件（去重共享的保留），
    // 再原子删除 组织内资产 / workspace / 组织（跨组织资产仅剥离本组织的 workspace）
    await purgeOrganizations([id]);
    revalidatePath("/super-admin/organizations");
    return {};
  } catch (err) {
    return { error: await explain(err) };
  }
}
