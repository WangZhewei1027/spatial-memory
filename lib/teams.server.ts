import "server-only";
import { db, jsonArrayFrom, jsonObjectFrom, sql } from "@/lib/db";
import { loadOrgAccess, requireOrgPermission, requireSuperAdmin, type Actor } from "@/lib/content-model/access.server";
import { ContentError, forbidden, invalid, notFound } from "@/lib/content-model/errors";
import { isRecord, isUuid, optionalString, requireEnum, requireNumber, requireUuid, type JsonRecord } from "@/lib/content-model/input";
import type { Trx } from "@/lib/content-model/tx.server";
import type { OrgRole } from "@/lib/permissions";
import { releaseObjectsIfUnreferenced } from "@/lib/storage/retention.server";
import { DEFAULT_UPLOAD_TYPES } from "@/lib/upload/types";

/** Teams, their members and invitation links. Content inside a team has its own services. */

const ROLES: readonly OrgRole[] = ["owner", "admin", "member", "viewer"];
/** A link can be forwarded, so it never grants ownership. */
const LINK_ROLES: readonly OrgRole[] = ["admin", "member", "viewer"];

function teamName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) throw invalid("名称不能为空");
  if (name.length > 100) throw invalid("名称不能超过 100 个字符");
  return name;
}

// ───────────────────────── teams ─────────────────────────

export async function listTeams(actor: Actor) {
  const { rows } = await sql<{
    id: string; name: string; description: string | null; created_at: Date; role: string;
    map_center: { lat: number; lng: number } | null; allowed_file_types: string[] | null;
    pinned_at: Date | null; archived_at: Date | null; is_official_template_library: boolean;
  }>`
    select teams.*, organization.archived_at, organization.is_official_template_library
    from public.get_user_organizations(${actor.userId}::uuid) teams
    join organization on organization.id = teams.id
  `.execute(db);
  return rows;
}

export async function listAllTeams(actor: Actor) {
  requireSuperAdmin(actor);
  return db.selectFrom("organization as o")
    .select((eb) => ["o.id", "o.name", "o.is_official_template_library", "o.description", "o.created_at", "o.created_by", "o.map_center", "o.allowed_file_types", "o.config",
      jsonArrayFrom(eb.selectFrom("organization_member as m").select((member) => ["m.id", "m.role", "m.user_id",
        jsonObjectFrom(member.selectFrom("users").select(["users.user_id", "users.name", "users.email"]).whereRef("users.user_id", "=", "m.user_id")).as("users")])
        .whereRef("m.organization_id", "=", "o.id")).as("organization_member")])
    .orderBy("o.created_at", "desc").execute();
}

export async function createTeam(actor: Actor, body: JsonRecord) {
  requireSuperAdmin(actor);
  const name = teamName(body.name);
  const description = optionalString(body.description, "description", { max: 2000 }) ?? null;
  const config = await db.selectFrom("app_config").select("value").where("key", "=", "default_allowed_file_types").executeTakeFirst();
  return db.transaction().execute(async (trx) => {
    const team = await trx.insertInto("organization").values({
      name, description, created_by: actor.userId,
      allowed_file_types: Array.isArray(config?.value) ? (config.value as string[]) : DEFAULT_UPLOAD_TYPES,
    }).returningAll().executeTakeFirstOrThrow();
    await trx.insertInto("organization_member").values({ organization_id: team.id, user_id: actor.userId, role: "owner" }).execute();
    return team;
  });
}

export async function getTeam(actor: Actor, id: string) {
  await requireOrgPermission(db, actor, id, "org.view");
  return db.selectFrom("organization").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
}

export async function updateTeam(actor: Actor, id: string, body: JsonRecord) {
  await requireOrgPermission(db, actor, id, "org.settings");
  const { map_center: center, allowed_file_types: types, config } = body;
  if (center !== undefined && center !== null && !isRecord(center)) throw invalid("无效的地图中心坐标");
  if (types !== undefined && types !== null && !(Array.isArray(types) && types.length <= 50 && types.every((type) => typeof type === "string")))
    throw invalid("无效的文件类型配置");
  if (config !== undefined && !isRecord(config)) throw invalid("无效的团队设置");
  const values = {
    ...(body.name !== undefined && { name: teamName(body.name) }),
    ...(body.description !== undefined && { description: optionalString(body.description, "description", { max: 2000 }) }),
    ...(center !== undefined && {
      map_center: center && JSON.stringify({ lat: requireNumber(center.lat, "map_center.lat", -90, 90), lng: requireNumber(center.lng, "map_center.lng", -180, 180) }),
    }),
    ...(types !== undefined && { allowed_file_types: types as string[] | null }),
    ...(config !== undefined && { config: JSON.stringify(config) }),
  };
  if (!Object.keys(values).length) return getTeam(actor, id);
  return db.updateTable("organization").set(values).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
}

/**
 * Only an empty team can be deleted; content is never cascaded. The counts are
 * taken under the team's row lock, and foreign keys catch a write that slips by.
 */
export async function deleteTeam(actor: Actor, id: string): Promise<void> {
  await requireOrgPermission(db, actor, id, "org.delete");
  const retiredKey = await db.transaction().execute(async (trx) => {
    const team = await lockTeam(trx, id);
    const { rows: [counts] } = await sql<{ workspaces: number; assets: number; scenes: number; placements: number; activities: number; activity_records: number }>`
      select
        (select count(*) from workspace where organization_id = ${id}::uuid)::int as workspaces,
        (select count(*) from asset where organization_id = ${id}::uuid)::int as assets,
        (select count(*) from scene where organization_id = ${id}::uuid)::int as scenes,
        (select count(*) from placement where organization_id = ${id}::uuid)::int as placements,
        (select count(*) from activity where organization_id = ${id}::uuid)::int as activities,
        (select count(*) from activity_record where organization_id = ${id}::uuid)::int as activity_records
    `.execute(trx);
    if (Object.values(counts).some((count) => count > 0)) {
      throw new ContentError("DEPENDENCY_CONFLICT",
        `无法删除：该团队仍保留内容（合集 ${counts.workspaces}、素材 ${counts.assets}、场景 ${counts.scenes}、投放 ${counts.placements}、活动 ${counts.activities}、活动记录 ${counts.activity_records}）。归档内容也会阻止删除。`,
        { counts });
    }
    await trx.deleteFrom("organization").where("id", "=", id).execute();
    return team.wechat_qr_center_image_key;
  }).catch((error: { code?: string }) => {
    if (error.code === "23503") throw new ContentError("DEPENDENCY_CONFLICT", "无法删除：该团队仍保留内容。归档内容也会阻止删除。");
    throw error;
  });
  if (retiredKey) await releaseObjectsIfUnreferenced([retiredKey], { userId: actor.userId, method: "DELETE", path: `/api/organizations/${id}` });
}

/** Personal order of the team switcher. Pinning again keeps the original position. */
export async function pinTeam(actor: Actor, body: JsonRecord): Promise<void> {
  const id = requireUuid(body.organizationId, "organizationId");
  if (typeof body.pinned !== "boolean") throw invalid("缺少参数");
  const access = await loadOrgAccess(db, actor, id);
  if (!access) throw notFound("团队不存在");
  if (!access.canRead) throw forbidden();
  if (body.pinned) {
    await db.insertInto("user_organization_pin").values({ user_id: actor.userId, organization_id: id })
      .onConflict((oc) => oc.columns(["user_id", "organization_id"]).doNothing()).execute();
  } else {
    await db.deleteFrom("user_organization_pin").where("user_id", "=", actor.userId).where("organization_id", "=", id).execute();
  }
}

// ───────────────────────── members ─────────────────────────

/** Serializes role changes, so two owners cannot demote each other at the same moment. */
async function lockTeam(trx: Trx, id: string) {
  const team = await trx.selectFrom("organization").select(["id", "wechat_qr_center_image_key"]).where("id", "=", id).forUpdate().executeTakeFirst();
  if (!team) throw notFound("团队不存在");
  return team;
}

async function loadMember(trx: Trx, teamId: string, memberId: string) {
  const member = await trx.selectFrom("organization_member").select(["id", "role", "user_id"])
    .where("id", "=", memberId).where("organization_id", "=", teamId).executeTakeFirst();
  if (!member) throw notFound("成员不存在");
  return member;
}

async function isOnlyOwner(trx: Trx, teamId: string): Promise<boolean> {
  const { count } = await trx.selectFrom("organization_member").select(({ fn }) => fn.countAll<number>().as("count"))
    .where("organization_id", "=", teamId).where("role", "=", "owner").executeTakeFirstOrThrow();
  return Number(count) <= 1;
}

export async function listMembers(actor: Actor, teamId: string) {
  await requireOrgPermission(db, actor, teamId, "org.members.view");
  return db.selectFrom("organization_member as m")
    .select((eb) => ["m.id", "m.role", "m.created_at", "m.user_id",
      jsonObjectFrom(eb.selectFrom("users").select(["users.user_id", "users.name", "users.email", "users.role"]).whereRef("users.user_id", "=", "m.user_id")).as("users")])
    .where("m.organization_id", "=", teamId).orderBy("m.created_at", "asc").execute();
}

export async function addMember(actor: Actor, teamId: string, body: JsonRecord) {
  const { orgRole } = await requireOrgPermission(db, actor, teamId, "org.members.add");
  if (!isUuid(body.user_id)) throw invalid("请选择要添加的用户");
  const role = requireEnum(body.role ?? "member", "role", ROLES);
  if (role === "owner" && !actor.superAdmin && orgRole !== "owner") throw forbidden("只有拥有者可以添加拥有者");
  const added = await db.insertInto("organization_member").values({ organization_id: teamId, user_id: body.user_id, role })
    .onConflict((oc) => oc.columns(["organization_id", "user_id"]).doNothing()).returningAll().executeTakeFirst()
    .catch((error: { code?: string }) => { throw error.code === "23503" ? notFound("用户不存在") : error; });
  if (!added) throw invalid("该用户已经是团队成员");
  return added;
}

export async function changeMemberRole(actor: Actor, teamId: string, body: JsonRecord) {
  const { orgRole } = await requireOrgPermission(db, actor, teamId, "org.members.changeRole");
  const memberId = requireUuid(body.member_id, "member_id");
  const role = requireEnum(body.role, "role", ROLES);
  const managesOwners = actor.superAdmin || orgRole === "owner";
  return db.transaction().execute(async (trx) => {
    await lockTeam(trx, teamId);
    const member = await loadMember(trx, teamId, memberId);
    if (member.role === "owner" && !managesOwners) throw forbidden("无法修改拥有者角色");
    if (role === "owner" && !managesOwners) throw forbidden("只有拥有者可以设置拥有者角色");
    if (member.role === "owner" && role !== "owner" && await isOnlyOwner(trx, teamId)) throw invalid("不能降级唯一的拥有者，请先转让所有权");
    return trx.updateTable("organization_member").set({ role }).where("id", "=", memberId).returningAll().executeTakeFirstOrThrow();
  });
}

/** The member's content stays; assets they maintained go back to the team's owners and admins. */
export async function removeMember(actor: Actor, teamId: string, memberId: string | null): Promise<void> {
  const { orgRole } = await requireOrgPermission(db, actor, teamId, "org.members.remove");
  const id = requireUuid(memberId, "member_id");
  await db.transaction().execute(async (trx) => {
    await lockTeam(trx, teamId);
    const member = await loadMember(trx, teamId, id);
    if (member.role === "owner" && !actor.superAdmin && orgRole !== "owner") throw forbidden("无法移除拥有者");
    if (member.role === "owner" && await isOnlyOwner(trx, teamId)) throw invalid("不能移除唯一的拥有者，请先转让所有权");
    await trx.deleteFrom("organization_member").where("id", "=", id).execute();
    await trx.updateTable("asset").set({ maintained_by: null }).where("organization_id", "=", teamId).where("maintained_by", "=", member.user_id).execute();
    await trx.insertInto("content_audit_log").values({
      organization_id: teamId, actor_id: actor.userId, action: "organization.member.remove",
      object_type: "organization_member", object_id: member.user_id, details: JSON.stringify({ maintained_assets_released: true }),
    }).execute();
  });
}

// ───────────────────────── invitation links ─────────────────────────

export type InvitationProblem = "invalid" | "revoked" | "expired";
const INVITATION_PROBLEMS: Record<InvitationProblem, string> = { invalid: "邀请无效", revoked: "邀请已撤销", expired: "邀请已过期" };

function invitationProblem(invitation: { revoked: boolean; expires_at: Date | null } | undefined): InvitationProblem | null {
  if (!invitation) return "invalid";
  if (invitation.revoked) return "revoked";
  return invitation.expires_at && new Date(invitation.expires_at).getTime() < Date.now() ? "expired" : null;
}

export async function listInvitations(actor: Actor, teamId: string) {
  await requireOrgPermission(db, actor, teamId, "org.members.add");
  return db.selectFrom("organization_invitation")
    .select(["id", "token", "role", "workspace_id", "expires_at", "use_count", "created_at", "created_by"])
    .where("organization_id", "=", teamId).where("revoked", "=", false).orderBy("created_at", "desc").execute();
}

export async function createInvitation(actor: Actor, teamId: string, body: JsonRecord) {
  await requireOrgPermission(db, actor, teamId, "org.members.add");
  const role = body.role ?? "member";
  if (!LINK_ROLES.includes(role as OrgRole)) throw invalid("邀请链接不能授予该角色");
  const expiresAt = body.expires_at == null ? null : new Date(String(body.expires_at));
  if (expiresAt && !(expiresAt.getTime() > Date.now())) throw invalid("邀请的有效期必须晚于现在");
  const workspaceId = body.workspace_id == null ? null : requireUuid(body.workspace_id, "workspace_id");
  if (workspaceId) {
    const map = await db.selectFrom("workspace").select("id").where("id", "=", workspaceId).where("organization_id", "=", teamId).executeTakeFirst();
    if (!map) throw invalid("地图合集不属于该团队");
  }
  return db.insertInto("organization_invitation")
    .values({ organization_id: teamId, workspace_id: workspaceId, token: crypto.randomUUID(), role: role as OrgRole, expires_at: expiresAt, created_by: actor.userId })
    .returning(["id", "token", "role", "workspace_id", "expires_at"]).executeTakeFirstOrThrow();
}

export async function revokeInvitation(actor: Actor, teamId: string, invitationId: string | null): Promise<void> {
  await requireOrgPermission(db, actor, teamId, "org.members.add");
  await db.updateTable("organization_invitation").set({ revoked: true })
    .where("id", "=", requireUuid(invitationId, "invitation_id")).where("organization_id", "=", teamId).execute();
}

/** Shown before signing in, so it reveals only the team's name and the offered role. */
export async function previewInvitation(token: string) {
  const invitation = await db.selectFrom("organization_invitation as i").innerJoin("organization as o", "o.id", "i.organization_id")
    .select(["i.workspace_id", "i.role", "i.revoked", "i.expires_at", "o.name"]).where("i.token", "=", token).executeTakeFirst();
  const problem = invitationProblem(invitation);
  return {
    valid: problem === null,
    reason: problem && INVITATION_PROBLEMS[problem],
    reason_code: problem,
    role: invitation?.role ?? null,
    organization_name: invitation?.name ?? null,
    has_workspace: Boolean(invitation?.workspace_id),
  };
}

/** Idempotent: an existing member keeps their role. The map is only where the invitee lands. */
export async function acceptInvitation(actor: Actor, token: string) {
  const invitation = await db.selectFrom("organization_invitation").select(["id", "organization_id", "workspace_id", "role", "revoked", "expires_at"])
    .where("token", "=", token).executeTakeFirst();
  const problem = invitationProblem(invitation);
  if (problem || !invitation) throw invalid(INVITATION_PROBLEMS[problem ?? "invalid"]);
  const joined = await db.insertInto("organization_member")
    .values({ organization_id: invitation.organization_id, user_id: actor.userId, role: invitation.role })
    .onConflict((oc) => oc.columns(["organization_id", "user_id"]).doNothing()).returning("id").executeTakeFirst();
  if (joined) {
    // The counter is informational; the person has already joined.
    await db.updateTable("organization_invitation").set({ use_count: sql<number>`use_count + 1` }).where("id", "=", invitation.id).execute().catch(() => undefined);
  }
  return { organization_id: invitation.organization_id, workspace_id: invitation.workspace_id };
}
