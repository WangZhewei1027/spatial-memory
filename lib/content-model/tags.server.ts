import "server-only";
import { db } from "@/lib/db";
import { requireOrgRead, requireWorkspaceEdit, requireWorkspaceRead, type Actor } from "./access.server";
import { ContentError, invalid, notFound } from "./errors";
import { isUuid, type JsonRecord } from "./input";

/** Tags belong to a map collection and follow its permissions. */

const DEFAULT_COLOR = "#808080";

function tagName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) throw invalid("请输入标签名称");
  if (name.length > 50) throw invalid("标签名称不能超过 50 个字符");
  return name;
}

function tagColor(value: unknown): string {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw invalid("标签颜色无效");
  return value;
}

function rejectDuplicate(error: { code?: string }): never {
  if (error.code === "23505") throw new ContentError("VALIDATION_FAILED", "该地图合集已有同名标签", undefined, 409);
  throw error;
}

async function editableTag(actor: Actor, id: string): Promise<string> {
  const tag = isUuid(id) ? await db.selectFrom("tag").select("workspace_id").where("id", "=", id).executeTakeFirst() : undefined;
  if (!tag) throw notFound("标签不存在");
  await requireWorkspaceEdit(db, actor, tag.workspace_id);
  return id;
}

export async function listTags(actor: Actor, scope: { workspaceId: string | null; organizationId: string | null }) {
  const { workspaceId, organizationId } = scope;
  const query = db.selectFrom("tag").selectAll("tag").orderBy("tag.name", "asc");
  if (workspaceId) {
    if (!isUuid(workspaceId)) throw notFound("合集不存在");
    await requireWorkspaceRead(db, actor, workspaceId);
    return query.where("tag.workspace_id", "=", workspaceId).execute();
  }
  if (!organizationId) throw invalid("需要指定团队或地图合集");
  if (!isUuid(organizationId)) throw notFound("团队不存在");
  await requireOrgRead(db, actor, organizationId);
  return query.innerJoin("workspace", "workspace.id", "tag.workspace_id").where("workspace.organization_id", "=", organizationId).execute();
}

export async function createTag(actor: Actor, body: JsonRecord) {
  if (!isUuid(body.workspace_id)) throw invalid("需要指定团队或地图合集");
  const values = { name: tagName(body.name), color: body.color == null ? DEFAULT_COLOR : tagColor(body.color), workspace_id: body.workspace_id, created_by: actor.userId };
  await requireWorkspaceEdit(db, actor, body.workspace_id);
  return db.insertInto("tag").values(values).returningAll().executeTakeFirstOrThrow().catch(rejectDuplicate);
}

export async function updateTag(actor: Actor, id: string, body: JsonRecord) {
  await editableTag(actor, id);
  const values = { ...(body.name !== undefined && { name: tagName(body.name) }), ...(body.color !== undefined && { color: tagColor(body.color) }) };
  if (!Object.keys(values).length) return db.selectFrom("tag").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
  return db.updateTable("tag").set(values).where("id", "=", id).returningAll().executeTakeFirstOrThrow().catch(rejectDuplicate);
}

export async function deleteTag(actor: Actor, id: string): Promise<void> {
  await db.deleteFrom("tag").where("id", "=", await editableTag(actor, id)).execute();
}
