import "server-only";
import { ContentError, forbidden, invalid, notFound } from "@/lib/content-model/errors";
import { optionalUuid, rejectUnknown, requireEnum, requireIdempotencyKey, requireNumber,
  requireString, requireUuid, type JsonRecord } from "@/lib/content-model/input";
import { audit, contentTransaction, lockKeys, requestHash, type Trx } from "@/lib/content-model/tx.server";
import { sql } from "@/lib/db";
import { DEFAULT_FOREST_TITLE, type ActivityLocation } from "./contracts";
import { parseForestConfig, parseForestOffset } from "./forest-input";
import { forestHit, forestSites, forestSnapshot, restricted, type Rules } from "./forest-state.server";
import { distanceMeters, parseLocation } from "./input";
import { lockPublicPlacement, parseParticipant } from "./runtime.server";
import { locationOf } from "./service.server";

const fields = {
  view: [], presence: [], mark: ["color", "shape", "code"],
  plant: ["species", "point_id", "ar_offset"],
  leaf: ["tree_id", "content"],
  read: ["tree_id"], water: ["tree_id"], invite: ["tree_id", "person_id"], accept: ["tree_id"],
  decline: ["tree_id"], leave: ["tree_id"], convert: ["tree_id", "species"],
  remove: ["entry_id"], report: ["entry_id"],
};
type Action = keyof typeof fields;
const colors = ["jade","amber","rose","sky","violet"] as const;
const shapes = ["oval","point","lobed"] as const;

type Context = {
  trx: Trx; action: Action; body: JsonRecord; rules: Rules; now: Date;
  placement: Awaited<ReturnType<typeof lockPublicPlacement>>;
  sites: Awaited<ReturnType<typeof forestSites>>;
  state: Awaited<ReturnType<typeof forestSnapshot>>;
};

async function applyAction({ trx, action, body, rules, now, placement, sites, state }: Context) {
  const member = state.me.id;
  const base = { author_id: member, placement_id: placement.id, activity_id: placement.activity_id, organization_id: placement.organization_id };
  const updateMe = trx.updateTable("forest_member").where("id", "=", member);
  const fix = body.user_lat !== undefined || body.user_lng !== undefined || body.accuracy !== undefined
    ? { ...parseLocation({ latitude: body.user_lat, longitude: body.user_lng })!, accuracy: requireNumber(body.accuracy, "accuracy", 0.01, 100000) } : null;
  const accurate = fix && fix.accuracy <= rules.maxAccuracyMeters;
  const { center, radius } = rules;
  if (center && radius && ["plant", "leaf", "water", "presence"].includes(action) &&
    (!fix || distanceMeters(fix, center) + fix.accuracy > radius)) throw invalid("请在活动范围内参与");
  if (action === "plant" || action === "presence") {
    if (!fix || !accurate) throw invalid("定位精度不足，请在开阔、安全的位置重试");
    if (restricted(sites, fix, fix.accuracy)) throw invalid("当前位置可能处于观察区或禁种区");
  }
  const near = (p: { location: ActivityLocation }) => !!(accurate && fix && distanceMeters(fix, p.location) + fix.accuracy <= rules.plantRadiusMeters);
  if (body.species !== undefined && body.species !== "memory") throw invalid("当前只支持记忆树");
  if (action === "presence") {
    const direct = state.trees.flatMap(t => t.location && t.zone === "plant" ? [{ id: t.id, location: t.location }] : []);
    const site = [...sites.filter(p => p.zone === "plant"), ...direct].filter(near)
      .sort((a,b) => distanceMeters(a.location,fix!) - distanceMeters(b.location,fix!))[0];
    if (!site) throw invalid("请到树下点亮印记");
    await updateMe.set({ present_until: new Date(+now + 120000), present_point_id: site.id }).execute();
    return null;
  }
  if (action === "mark") {
    const code = requireString(body.code, "code", { max: 6 });
    if (!/^[^\p{C}\p{Z}]{2,3}$/u.test(code)) throw invalid("短印需要 2 至 3 个可见字符");
    await updateMe.set({ code, color: requireEnum(body.color, "color", colors), shape: requireEnum(body.shape, "shape", shapes) }).execute();
    return null;
  }
  if (action === "plant") {
    if (!fix) throw invalid("种植需要定位");
    const pointId = optionalUuid(body.point_id, "point_id");
    const point = pointId ? sites.find(p => p.id === pointId) : null;
    if (pointId) {
      if (!point || point.zone !== "plant" || restricted(sites, point.location)) throw invalid("此处不是可种点");
      if (!near(point)) throw invalid("请靠近可种点，距离与定位误差之和需在种植半径内");
      if (center && radius && distanceMeters(point.location, center) > radius) throw invalid("可种点在活动范围外");
      if (state.trees.filter(t => t.point_id === point.id).length >= point.capacity) throw invalid("该点位已种满");
    }
    const offset = parseForestOffset(body.ar_offset);
    const origin = point?.location ?? fix;
    const hit = offset ? forestHit(origin, offset, rules, sites, fix.accuracy, !point) : origin;
    if (!hit) throw invalid("AR 落点可能超出可种范围或进入限制区，请重新选点");
    // The device limits horizontal plane hits to 8 m. Allow 10 cm for projection and rounding.
    if (offset && distanceMeters(fix, hit) > 8.1) throw invalid("AR 落点距手机过远，请重新选点");
    const location = point?.location ?? hit;
    const planted = await trx.insertInto("forest_entry").values({ ...base, kind: "tree", content: DEFAULT_FOREST_TITLE,
      point_id: point?.id ?? null, longitude: location.longitude, latitude: location.latitude,
      ar_east_m: point ? offset?.east : null, ar_north_m: point ? offset?.north : null,
      species: "memory" }).returning("id").executeTakeFirstOrThrow();
    return planted.id;
  }
  if (action === "remove" || action === "report") {
    const entryId = requireUuid(body.entry_id, "entry_id");
    const leaf = state.leaves.find(l => l.id === entryId);
    const host = state.trees.find(t => t.id === (leaf?.tree_id ?? entryId));
    if (!host) throw notFound("这条内容已不可用");
    const own = leaf ? leaf.author.id === member : host.mine;
    if (action === "report") {
      if (own) throw invalid("不能举报自己的内容");
      return entryId;
    }
    const entry = { id: entryId, placement_id: placement.id };
    // Withdrawing your own words erases them. A tree also carries other people's
    // messages, and an owner's removal of a guest's message stays reviewable.
    if (leaf && own) await trx.deleteFrom("forest_entry").where(eb => eb.and(entry)).execute();
    else if (host.mine) await trx.updateTable("forest_entry").set({ status: "hidden", lock_version: sql`lock_version + 1` })
      .where(eb => eb.and(entry)).execute();
    else throw forbidden("只能移除自己的内容，或自己树上的留言");
    return entryId;
  }
  const treeId = requireUuid(body.tree_id, "tree_id");
  const tree = state.trees.find(t => t.id === treeId);
  if (!tree) throw notFound("这棵树已不可用");
  if (action === "read") return tree.id;
  const point = tree.location ? { location: tree.location, zone: tree.zone } : sites.find(p => p.id === tree.point_id);
  if (!point || point.zone !== "plant") throw invalid("此处只允许观察");
  if (action === "water") {
    if (tree.watered_today) throw invalid("今天已经浇过这棵树了");
  } else if (action === "leaf") {
    // Check the original input because trim() also removes leading and trailing line breaks.
    if (typeof body.content === "string" && /[\r\n\u2028\u2029]/u.test(body.content)) throw invalid("留言只能写一行");
    const content = requireString(body.content, "content", { max: rules.maxLength });
    if (content.includes("\0")) throw invalid("留言中含有无效字符");
    await trx.insertInto("forest_entry").values({ ...base, kind: "leaf", point_id: tree.location ? null : tree.point_id, tree_id: tree.id,
      content, onsite: near(point) }).execute();
  } else {
    const update = trx.updateTable("forest_entry").where("id", "=", tree.id).where("placement_id", "=", placement.id);
    if (action === "invite") {
      if (!tree.mine) throw forbidden();
      const person = requireUuid(body.person_id, "person_id");
      if (!["memory", "dialogue"].includes(tree.species) || tree.partner || tree.invited || person === member ||
        !state.leaves.some(l => l.tree_id === tree.id && l.author.id === person && l.content)) throw invalid("请邀请这棵树的其他公开留言者");
      await update.set({ invited_id: person }).execute();
    } else if (action === "accept" || action === "decline") {
      if (tree.invited?.id !== member) throw forbidden("邀请已失效");
      await update.set({ invited_id: null, partner_id: action === "accept" ? member : null }).execute();
    } else if (action === "leave") {
      if (!tree.mine && tree.partner?.id !== member) throw forbidden();
      await update.set({ invited_id: null, partner_id: null }).execute();
    } else if (action === "convert") {
      if (!tree.mine) throw forbidden();
      if (tree.partner || tree.invited) throw invalid("请先结束共同照料或邀请");
      await update.set({ species: "memory", lock_version: sql`lock_version + 1` }).execute();
    } else throw invalid("不支持的林路操作");
  }
  return tree.id;
}

export async function forestCommand(body: JsonRecord): Promise<Context["state"] & { planted_tree_id?: string }> {
  const action = requireEnum(body.action, "action", Object.keys(fields) as Action[]);
  const placementId = requireUuid(body.placement_id, "placement_id");
  const hash = requestHash([placementId, parseParticipant(body.participant_id)]);
  const key = action === "view" || action === "presence" ? null : requireIdempotencyKey(body.idempotency_key);
  rejectUnknown(body, ["action", "placement_id", "participant_id", "idempotency_key", "user_lat", "user_lng", "accuracy", ...fields[action]]);
  return contentTransaction(async trx => {
    const placement = await lockPublicPlacement(trx, placementId);
    if (placement.type !== "forest") throw notFound("林路活动不存在或未开启");
    const rules = { ...parseForestConfig(placement.config), center: locationOf(placement), radius: placement.radius_meters };
    // Serialize site capacity, idempotent writes and two-party invitations per placement.
    // Browsing takes no exclusive lock, so visitors never queue behind each other.
    if (action !== "view") await lockKeys(trx, ["forest:" + placementId]);
    const now = new Date();
    const findMe = () => trx.selectFrom("forest_member").select("id").where("placement_id", "=", placementId)
      .where("participant_hash", "=", hash).executeTakeFirst();
    let me = await findMe();
    if (!me) {
      const salt = parseInt(hash.slice(0, 8), 16);
      // Two first views from one device can race. The loser reads the winner's row.
      me = await trx.insertInto("forest_member").values({ placement_id: placementId, participant_hash: hash,
        color: colors[salt % colors.length], shape: shapes[salt % shapes.length],
        code: "叶" + hash.slice(-2).toUpperCase() })
        .onConflict(oc => oc.columns(["placement_id", "participant_hash"]).doNothing()).returning("id").executeTakeFirst() ?? await findMe();
      if (!me) throw new ContentError("INTERNAL", "暂时无法加入林路，请重试");
    }
    const memberId = me.id;
    const sites = await forestSites(trx, placement.activity_id);
    const snapshot = () => forestSnapshot(trx, placementId, memberId, sites, rules, now);
    const state = await snapshot();
    if (action === "view") return state;
    const fingerprint = requestHash(body);
    if (key) {
      const replay = await trx.selectFrom("forest_action").select(["request_hash", "tree_id"])
        .where("placement_id", "=", placementId).where("member_id", "=", memberId).where("idempotency_key", "=", key).executeTakeFirst();
      if (replay) {
        if (replay.request_hash !== fingerprint) throw new ContentError("IDEMPOTENCY_CONFLICT", "请求标识已用于其他操作");
        return action === "plant" && replay.tree_id ? { ...state, planted_tree_id: replay.tree_id } : state;
      }
    }
    const treeId = await applyAction({ trx, action, body, placement, state, sites, rules, now });
    if (key) {
      await trx.insertInto("forest_action").values({ placement_id: placementId, member_id: memberId, action,
        tree_id: treeId, idempotency_key: key, request_hash: fingerprint }).execute();
      if (action !== "read") await audit(trx, { organizationId: placement.organization_id, workspaceId: placement.workspace_id,
        actorId: null, action: "forest." + action, objectType: "activity_placement", objectId: placementId });
    }
    const result = await snapshot();
    return action === "plant" && treeId ? { ...result, planted_tree_id: treeId } : result;
  });
}
