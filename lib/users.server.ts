import "server-only";
import { createUserWithPassword, deleteAuthUser, UserExistsError } from "@/lib/auth/users.server";
import { requireOrgPermission, requireSuperAdmin, type Actor } from "@/lib/content-model/access.server";
import { invalid, notFound } from "@/lib/content-model/errors";
import { isUuid, requireEnum, type JsonRecord } from "@/lib/content-model/input";
import { db, sql } from "@/lib/db";
import { PHONE_EMAIL_DOMAIN } from "@/lib/phone-email";
import { computeUserDeletionPlan, purgeOrganizations } from "@/lib/user-deletion.server";

const GLOBAL_ROLES = ["user", "super_admin"] as const;
const SUMMARY = ["user_id", "name", "email", "role"] as const;

async function requireUser(id: string) {
  const user = isUuid(id) ? await db.selectFrom("users").select(["user_id", "role"]).where("user_id", "=", id).executeTakeFirst() : undefined;
  if (!user) throw notFound("用户不存在");
  return user;
}

export async function getProfile(actor: Actor) {
  return db.selectFrom("users").select(SUMMARY)
    // Google-only accounts have no password to change.
    .select((eb) => eb.exists(eb.selectFrom("auth.account").select("auth.account.id").where("auth.account.user_id", "=", actor.userId)
      .where("auth.account.provider_id", "=", "credential")).as("has_password"))
    .where("user_id", "=", actor.userId).executeTakeFirstOrThrow();
}

export async function renameSelf(actor: Actor, body: JsonRecord) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) throw invalid("名称不能为空");
  if (name.length > 50) throw invalid("名称不能超过 50 个字符");
  return db.updateTable("users").set({ name }).where("user_id", "=", actor.userId).returning(SUMMARY).executeTakeFirstOrThrow();
}

/** Names behind user ids, for people who share a team with the caller. */
export async function resolveUsers(actor: Actor, ids: string[]) {
  const wanted = [...new Set(ids.filter(isUuid))].slice(0, 200);
  if (!wanted.length) return [];
  let query = db.selectFrom("users as u").select(["u.user_id", "u.name", "u.email"]).where("u.user_id", "in", wanted);
  if (!actor.superAdmin) {
    query = query.where((eb) => eb.or([
      eb("u.user_id", "=", actor.userId),
      eb.exists(eb.selectFrom("organization_member as theirs").innerJoin("organization_member as mine", "mine.organization_id", "theirs.organization_id")
        .select("theirs.id").whereRef("theirs.user_id", "=", "u.user_id").where("mine.user_id", "=", actor.userId)),
    ]));
  }
  return query.execute();
}

/** Exact email or phone, or a name/email prefix of 3+ characters, so accounts cannot be listed. */
export async function searchUsers(actor: Actor, teamId: string | null, text: string) {
  if (!teamId) throw invalid("请选择团队");
  await requireOrgPermission(db, actor, teamId, "org.members.add");
  const q = text.trim();
  const query = db.selectFrom("users").select(["user_id", "name", "email"]).limit(20);
  if (q.includes("@")) return query.where("email", "=", q.toLowerCase()).execute();
  if (/^\d{11}$/.test(q)) return query.where("email", "=", `${q}@${PHONE_EMAIL_DOMAIN}`).execute();
  if (q.length < 3) return [];
  const prefix = `${q.replace(/[%_\\]/g, "\\$&")}%`;
  return query.where((eb) => eb.or([eb("name", "ilike", prefix), eb("email", "ilike", prefix)])).execute();
}

// ───────────────────────── super admin ─────────────────────────

export async function listUsers(actor: Actor) {
  requireSuperAdmin(actor);
  return db.selectFrom("users").select([...SUMMARY, "created_at", "last_sign_in_at"]).orderBy("created_at", "desc").execute();
}

export async function createUser(actor: Actor, body: JsonRecord) {
  requireSuperAdmin(actor);
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid("邮箱格式无效");
  if (password.length < 6) throw invalid("密码长度至少 6 位");
  const role = requireEnum(body.role ?? "user", "role", GLOBAL_ROLES);
  const { id } = await createUserWithPassword({ email, password, name, emailVerified: true })
    .catch((error: unknown) => { throw error instanceof UserExistsError ? invalid("该邮箱已被注册") : error; });
  try {
    // The insert trigger already created public.users.
    await db.updateTable("users").set({ name: name || null, role }).where("user_id", "=", id).execute();
  } catch (error) {
    await deleteAuthUser(id);
    throw error;
  }
  return { user_id: id, email, name, role };
}

export async function changeUserRole(actor: Actor, id: string, body: JsonRecord) {
  requireSuperAdmin(actor);
  const role = requireEnum(body.role, "role", GLOBAL_ROLES);
  await requireUser(id);
  if (id === actor.userId) throw invalid("不能修改自己的角色");
  return db.updateTable("users").set({ role }).where("user_id", "=", id).returningAll().executeTakeFirstOrThrow();
}

export async function previewUserDeletion(actor: Actor, id: string) {
  requireSuperAdmin(actor);
  const target = await requireUser(id);
  if (id === actor.userId) return { blocked: "self", orgs: [] };
  if (target.role === "super_admin") return { blocked: "super_admin", orgs: [] };
  return { blocked: null, orgs: (await computeUserDeletionPlan(id)).orgs };
}

/**
 * Teams the user solely owns get a successor, or are purged when nobody else is
 * in them. The order (promote, purge, delete the account) lets any failure be retried.
 */
export async function deleteUser(actor: Actor, id: string) {
  requireSuperAdmin(actor);
  const target = await requireUser(id);
  if (id === actor.userId) throw invalid("不能删除自己");
  if (target.role === "super_admin") throw invalid("不能删除超级管理员，请先将其降级");
  const plan = await computeUserDeletionPlan(id);
  if (plan.promoteOrgIds.length) await sql`select public.promote_owner_successors(${plan.promoteOrgIds}::uuid[], ${id}::uuid)`.execute(db);
  const purge = await purgeOrganizations(plan.deleteOrgIds);
  if (!await deleteAuthUser(id)) throw new Error(`auth user not found: ${id}`);
  return { promotedOrgIds: plan.promoteOrgIds, deletedOrgIds: plan.deleteOrgIds, deletedAssets: purge.deletedAssets, deletedFiles: purge.deletedFiles };
}
