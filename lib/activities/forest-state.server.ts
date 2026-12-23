import "server-only";
import { sql } from "@/lib/db";
import { requireEnum } from "@/lib/content-model/input";
import type { Executor } from "@/lib/content-model/tx.server";
import { FOREST_SPECIES, type ActivityLocation } from "./contracts";
import { parseForestPoint, type parseForestConfig } from "./forest-input";
import { distanceMeters } from "./input";
import { invalid } from "@/lib/content-model/errors";

export type Rules = ReturnType<typeof parseForestConfig> & { center: ActivityLocation | null; radius: number | null };
type ForestOffset = { east: number; north: number };
const DAY = 86_400_000;
const localDay = (date: Date) => new Date(date.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
function ceremonyOpen(rules: Rules, now: Date) {
  return !rules.ceremonyStart || !rules.ceremonyEnd ||
    (Date.parse(rules.ceremonyStart) <= now.getTime() && now.getTime() <= Date.parse(rules.ceremonyEnd));
}

export async function forestSites(exec: Executor, activityId: string) {
  const points = await exec.selectFrom("activity_point").where("activity_id", "=", activityId)
    .select(["id", "name", "state", "forest", "starter_id", "starter_planted_at",
      sql<number | null>`ST_X(location)`.as("longitude"), sql<number | null>`ST_Y(location)`.as("latitude")]).execute();
  return points.flatMap(p => {
    if (p.longitude === null || p.latitude === null || !p.forest || p.state !== "active") return [];
    const location = { longitude: p.longitude, latitude: p.latitude };
    return [{ id: p.id, name: p.name, starterId: p.starter_id, plantedAt: p.starter_planted_at, location, ...parseForestPoint(p.forest) }];
  });
}
type Sites = Awaited<ReturnType<typeof forestSites>>;
type Site = Pick<Sites[number], "id" | "location" | "name" | "zone">;
export function restricted(sites: Sites, at: ActivityLocation, error = 0) {
  return sites.some(s => s.zone !== "plant" && distanceMeters(at, s.location) <= s.radiusMeters + error);
}

// Direct trees are not team-managed sites. Both snapshots and attachment reads
// must re-evaluate their stored location against the current map restrictions.
export function directTreeZone(at: ActivityLocation, zones: Sites, area: Pick<Rules, "center" | "radius">) {
  if (area.center && area.radius && distanceMeters(at, area.center) > area.radius) return null;
  let zone: "plant" | "observe" = "plant";
  for (const site of zones) {
    if (site.zone === "plant" || distanceMeters(at, site.location) > site.radiusMeters) continue;
    if (site.zone === "forbid") return null;
    zone = "observe";
  }
  return zone;
}

// The mini-program uses the same tangent approximation about the WGS84 fix
// for direct planting, or the site's center for older clients.
export function forestHit(site: ActivityLocation, offset: ForestOffset, rules: Rules, zones: Sites, error = 0, direct = false): ActivityLocation | null {
  if (!direct && Math.hypot(offset.east, offset.north) + error > rules.plantRadiusMeters) return null;
  const metersPerDegree = 6371000 * Math.PI / 180;
  const cos = Math.cos(site.latitude * Math.PI / 180);
  const latitude = site.latitude + offset.north / metersPerDegree;
  if (cos < 1e-6 || Math.abs(latitude) > 90) return null;
  const longitude = (site.longitude + offset.east / (metersPerDegree * cos) + 540) % 360 - 180;
  const hit = { latitude, longitude };
  if (rules.center && rules.radius && distanceMeters(hit, rules.center) + error > rules.radius) return null;
  return restricted(zones, hit, error) ? null : hit;
}

/** Called under the activity write lock after editing points, approving a site or restoring a tree. */
export async function validateForestSites(exec: Executor, id: string, area: { location: ActivityLocation | null; radius_meters: number | null }) {
  const sites = await forestSites(exec, id);
  if (sites.length > 500) throw invalid("最多启用 500 个点位");
  const occupied = await exec.selectFrom("forest_entry").where("activity_id", "=", id)
    .where("kind", "=", "tree").where("status", "=", "visible").select(["point_id", sql<number>`count(*)::int`.as("count")])
    .groupBy(["placement_id", "point_id"]).execute();
  const counts = new Map<string, number>();
  for (const row of occupied) if (row.point_id) counts.set(row.point_id, Math.max(counts.get(row.point_id) ?? 0, row.count));
  for (const site of sites) {
    if (site.zone !== "plant") continue;
    if (restricted(sites, site.location)) throw invalid(`「${site.name}」位于观察区或禁种区内`);
    if ((counts.get(site.id) ?? 0) + Number(!!site.starter) > site.capacity) throw invalid(`「${site.name}」的树木数量超出配额`);
    if (area.location && area.radius_meters && distanceMeters(site.location, area.location) > area.radius_meters) {
      throw invalid(`「${site.name}」位于活动范围外`);
    }
  }
}

const ORGANIZER_ID = "00000000-0000-4000-8000-000000000000";
const organizer = { id: ORGANIZER_ID, code: "园丁", color: "jade", shape: "lobed", present: false };
export function mediaType(mime: string | null) {
  return mime === null ? null : mime.startsWith("image/") ? "image" as const : "audio" as const;
}

// Project from currently visible entries so moderation also removes leaves from growth and AR.
export async function forestSnapshot(exec: Executor, placementId: string, meId: string, sites: Sites, rules: Rules, now: Date) {
  const members = await exec.selectFrom("forest_member").where("placement_id", "=", placementId)
    .select(["id", "code", "color", "shape", "present_until", "present_point_id"]).execute();
  const membersById = new Map(members.map(m => [m.id, m]));
  const me = membersById.get(meId)!;
  function mark(id: string) {
    const m = membersById.get(id);
    return m ? { id: m.id, code: m.code, color: m.color, shape: m.shape,
      present: !!(me.present_until && me.present_until > now && me.present_point_id === m.present_point_id && m.present_until && m.present_until > now) } : organizer;
  }
  const entries = await exec.selectFrom("forest_entry").where("placement_id", "=", placementId)
    .where(eb => eb.or([eb("status", "=", "visible"), eb.and([eb("author_id", "=", meId), eb("kind", "=", "proposal")])]))
    .select(["id", "kind", "author_id", "content", "hook", "species", "point_id", "tree_id", "partner_id",
      "invited_id", "branch", "answer", "onsite", "open_at", "nutrient_at", "media_mime", "created_at", "status", "longitude", "latitude",
      "ar_east_m", "ar_north_m"])
    .orderBy("created_at").orderBy("id").execute();
  const actions = await exec.selectFrom("forest_action").where("placement_id", "=", placementId)
    .where(eb => eb.or([eb("action", "=", "water"), eb.and([eb("action", "in", ["read", "report"]), eb("member_id", "=", meId)])]))
    .select(["member_id", "tree_id", "action", sql<Date>`max(created_at)`.as("latest"), sql<number>`count(*)::int`.as("count")])
    .groupBy(["member_id", "tree_id", "action"]).execute();
  // A reported tree or message disappears for the reporter at once. Everyone
  // else keeps seeing it until a team member hides it.
  const reported = new Set(actions.filter(a => a.action === "report").map(a => a.tree_id));
  const rows = entries.filter(r => !reported.has(r.id));
  const sitesById = new Map<string, Site>(sites.filter(s => s.zone !== "forbid").map(s => [s.id, s]));
  const zones = sites.filter(s => s.zone !== "plant");
  const notices = new Set<string>();
  const proposals = rows.filter(r => r.kind === "proposal").map(r => ({
    id: r.id, name: r.content, status: r.status, created_at: r.created_at.toISOString(),
  }));
  const topics = sites.flatMap(p => p.starter && p.starterId && p.plantedAt && p.zone === "plant" && !reported.has(p.starterId) ? [{
    id: p.starterId, point_id: p.id, title: p.starter.title, species: p.starter.species, hook: p.starter.hook ?? null,
    author: organizer, partner: null as typeof organizer | null,
    invited: null as typeof organizer | null, created_at: p.plantedAt.toISOString(), ar_offset: null as ForestOffset | null,
    location: null as ActivityLocation | null, zone: p.zone as Site["zone"],
  }] : []);
  for (const r of rows) {
    if (r.kind !== "tree") continue;
    const location = !r.point_id && r.latitude !== null && r.longitude !== null
      ? { latitude: r.latitude, longitude: r.longitude } : null;
    if (location) {
      const zone = directTreeZone(location, zones, rules);
      if (zone) sitesById.set(r.id, { id: r.id, location, zone, name: r.content });
    }
    const point = sitesById.get(r.point_id ?? r.id);
    const moved = point && (r.longitude !== point.location.longitude || r.latitude !== point.location.latitude);
    if (r.author_id === meId || r.partner_id === meId) {
      if (!point) notices.add(location ? `「${r.content}」已超出活动范围或位于禁种区，树已停止展示。` : `「${r.content}」所在点位已归档或禁种，树已停止展示。`);
      else if (moved) notices.add(`「${r.content}」已随点位迁至「${point.name}」。`);
      else if (point.zone === "observe") notices.add(`「${point.name}」已调整为观察区，请勿在此种植。`);
    }
    if (!point) continue;
    // A site can move or become restricted after planting. Don't carry an old
    // offset across the relocation, or into a newly closed area.
    const offset = !moved && r.ar_east_m !== null && r.ar_north_m !== null ? { east: r.ar_east_m, north: r.ar_north_m } : null;
    topics.push({ id: r.id, point_id: point.id, location, zone: point.zone, title: r.content, hook: r.hook, species: requireEnum(r.species, "species", FOREST_SPECIES),
      ar_offset: location ? { east: 0, north: 0 } : offset && forestHit(point.location, offset, rules, zones) ? offset : null,
      author: mark(r.author_id), partner: r.partner_id ? mark(r.partner_id) : null, invited: r.invited_id && (r.author_id === meId || r.invited_id === meId) ? mark(r.invited_id) : null,
      created_at: r.created_at.toISOString() });
  }
  const ids = new Set(topics.map(t => t.id));
  const leaves = rows.flatMap(r => {
    if (r.kind !== "leaf" || !r.tree_id || !ids.has(r.tree_id)) return [];
    const sealed = !!r.open_at && r.open_at > now;
    const size = Math.min(5, Math.ceil(Math.sqrt(Array.from(r.content).length / 12) *
      (r.onsite ? 1.35 : 1) * (r.answer ? 1.3 : 1) * (r.media_mime ? 1.4 : 1)));
    return [{ id: r.id, tree_id: r.tree_id, author: mark(r.author_id), content: sealed ? null : r.content,
      branch: sealed ? null : r.branch, answer: !sealed && r.answer, onsite: r.onsite, size: sealed ? 1 : size,
      nutrient: !!r.nutrient_at, created_at: r.created_at.toISOString(), open_at: r.open_at?.toISOString() ?? null,
      media_type: sealed ? null : mediaType(r.media_mime), media_url: !sealed && r.media_mime ? "/api/miniapp/forest/media/" + r.id : null }];
  });

  // A single pass over interactions keeps a crowded walk linear in the number of leaves.
  const stats = new Map(topics.map(t => [t.id, {
    count: 0, weight: 0, voices: new Set<string>(), dates: new Set<string>(), latest: Date.parse(t.created_at),
    read: 0, myWater: 0, lastOwner: 0, water: 0, unread: 0,
  }]));
  for (const a of actions) {
    const s = stats.get(a.tree_id ?? "");
    if (!s || a.action === "report") continue;
    const time = a.latest.getTime();
    if (a.action === "read") { s.read = time; continue; }
    s.latest = Math.max(s.latest, time);
    s.water += a.count;
    if (a.member_id === meId) s.myWater = time;
  }
  const byId = new Map(topics.map(t => [t.id, t]));
  for (const a of actions) {
    if (a.action !== "water" || !a.tree_id) continue;
    const t = byId.get(a.tree_id);
    if (!t) continue;
    const s = stats.get(t.id)!;
    if (a.member_id === t.author.id) s.lastOwner = a.latest.getTime();
    if (a.member_id !== meId && a.latest.getTime() > s.read) s.unread++;
  }
  for (const leaf of leaves) {
    const t = byId.get(leaf.tree_id)!;
    const s = stats.get(t.id)!;
    const time = Date.parse(leaf.created_at);
    s.count++;
    s.weight += leaf.size + (leaf.nutrient ? 2 : 0);
    s.voices.add(leaf.author.id);
    s.dates.add(localDay(new Date(time)));
    s.latest = Math.max(s.latest, time);
    if (leaf.author.id === t.author.id) s.lastOwner = Math.max(s.lastOwner, time);
    if (leaf.author.id !== meId && Math.max(time, leaf.content && leaf.open_at ? Date.parse(leaf.open_at) : 0) > s.read) s.unread++;
  }
  for (const r of rows) {
    const s = stats.get(r.tree_id ?? "");
    if (s && r.nutrient_at && r.author_id === meId && r.nutrient_at.getTime() > s.read) s.unread++;
  }
  const today = localDay(now);
  const trees = topics.map(t => {
    const s = stats.get(t.id)!;
    const mine = t.author.id === meId;
    const birthday = localDay(new Date(t.created_at));
    const anniversary = t.species === "memory" && today > birthday && today.slice(5) === birthday.slice(5);
    if (anniversary && (mine || t.partner?.id === meId || s.myWater)) notices.add(`今天是「${t.title}」的周年纪念日，回来看看吧。`);
    const wilted = now.getTime() - s.latest >= rules.wiltDays * DAY * (t.species === "dialogue" ? 0.6 : 1);
    const growth = (t.species === "chronicle" ? s.dates.size * 3 : s.weight) + s.water;
    const flowering = t.species === "question" ? s.voices.size >= 3 : t.species === "chronicle" ? s.dates.size >= 3 :
      t.species === "ceremony" ? ceremonyOpen(rules, now) && s.voices.size >= 2 :
      t.species === "dialogue" ? (t.author.id === ORGANIZER_ID ? s.voices.size >= 2 :
        !!t.partner && s.voices.has(t.author.id) && s.voices.has(t.partner.id)) :
      anniversary || growth >= 16;
    return { ...t, mine, leaf_count: s.count, growth: Math.min(1, growth / (t.species === "memory" ? 24 : 12)),
      last_active_at: new Date(s.latest).toISOString(), flowering: flowering && !wilted, wilted,
      unread: mine || t.partner?.id === meId || s.myWater || s.voices.has(meId) ? s.unread : 0, watered: !!s.myWater, watered_today: localDay(new Date(s.myWater)) === today,
      owner_returned: !!s.myWater && s.lastOwner > s.myWater };
  });
  // Only people who chose to light up at the same place see each other.
  const here = members.filter(m => m.id !== meId).map(m => mark(m.id)).filter(m => m.present);
  return { me: mark(meId), here, trees, leaves, notices: [...notices], proposals, server_time: now.toISOString() };
}
