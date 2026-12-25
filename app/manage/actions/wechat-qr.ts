"use server";
import { getSessionUser } from "@/lib/auth/server";
import { publicObjectUrl } from "@/lib/assets/urls";
import { db } from "@/lib/db";
import { loadActor, requireOrgRead, requireWorkspaceRead } from "@/lib/content-model/access.server";
import { getScene } from "@/lib/scene/service.server";
import { requireUuid } from "@/lib/content-model/input";
import { buildEntryLink, buildQrObjectKey, buildSceneQrObjectKey, buildWorkspaceMiniProgramPath, buildSceneMiniProgramPath, isWeChatQrEnvironment, type WeChatQrEnvironment } from "@/lib/wechat-qr";
import { getOrCreateQr } from "@/lib/wechat-qr.server";

async function actor() {
  const user = await getSessionUser();
  if (!user) throw new Error("未授权");
  return loadActor(db, user.id);
}

export interface TeamQrResult {
  /** The WeChat mini-program code. */
  url?: string;
  centerImageUrl?: string | null;
  /** Why there is no WeChat code, or why nothing can be shown at all. */
  error?: string;
  /** The address for the ordinary QR code. Present whenever the caller may open the target. */
  link?: string;
}

/** Where an ordinary QR code leads: the mobile web version once it has an address, until then this site. */
const entryBase = () => process.env.MOBILE_WEB_URL || process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

async function loadTeamQr(organizationId: string, key: string, path: string, environment: WeChatQrEnvironment, link: string): Promise<TeamQrResult> {
  const [qr, org] = await Promise.all([
    // The ordinary code needs nothing from WeChat, so it stays available when WeChat or its credentials fail.
    getOrCreateQr(key, path, environment).then(url => ({ url }), (error: unknown) => ({ error: error instanceof Error ? error.message : "二维码生成失败" })),
    db.selectFrom("organization").select("wechat_qr_center_image_key").where("id", "=", organizationId).executeTakeFirstOrThrow(),
  ]);
  return { ...qr, link, centerImageUrl: org.wechat_qr_center_image_key ? publicObjectUrl(org.wechat_qr_center_image_key) : null };
}

export async function getOrCreateWorkspaceQRCode(input: { organizationId: string; workspaceId?: string | null; environment: WeChatQrEnvironment }): Promise<TeamQrResult> {
  try {
    const current = await actor();
    if (!isWeChatQrEnvironment(input.environment)) throw new Error("无效的小程序版本");
    const organizationId = requireUuid(input.organizationId, "organizationId");
    const workspaceId = input.workspaceId ? requireUuid(input.workspaceId, "workspaceId") : null;
    const access = await requireOrgRead(db, current, organizationId);
    if (access.org.archived_at) throw new Error("团队已归档");
    if (workspaceId) {
      const collection = await requireWorkspaceRead(db, current, workspaceId);
      if (collection.workspace.organization_id !== organizationId || collection.workspace.archived_at) throw new Error("地图合集不存在或已归档");
    }
    return await loadTeamQr(organizationId, buildQrObjectKey(organizationId, workspaceId, input.environment), buildWorkspaceMiniProgramPath(organizationId, workspaceId), input.environment, buildEntryLink(entryBase(), organizationId, { workspaceId }));
  } catch (error) { return { error: error instanceof Error ? error.message : "二维码生成失败" }; }
}

export async function getOrCreateSceneQRCode(sceneId: string, environment: WeChatQrEnvironment): Promise<TeamQrResult> {
  try {
    const current = await actor();
    if (!isWeChatQrEnvironment(environment)) throw new Error("无效的小程序版本");
    const scene = await getScene(current, requireUuid(sceneId, "sceneId"));
    const access = await requireOrgRead(db, current, scene.organization_id);
    if (scene.state !== "active" || access.org.archived_at) throw new Error("场景或团队已归档");
    return await loadTeamQr(scene.organization_id, buildSceneQrObjectKey(scene.organization_id, scene.id, environment), buildSceneMiniProgramPath(scene.organization_id, scene.id), environment, buildEntryLink(entryBase(), scene.organization_id, { sceneId: scene.id }));
  } catch (error) { return { error: error instanceof Error ? error.message : "二维码生成失败" }; }
}
