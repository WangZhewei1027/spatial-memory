import { activityDistance, validActivityLocation, type ActivityLocation, type ActivityPlacement, type ActivityPoint } from "../activities/state";
import { FOREST_SPECIES, type ForestSpecies } from "./config";
import { distanceText, mapPosition, type ForestFix, type ForestOffset } from "./location";

export const TREE_NAME = "记忆树";
export const colors = { jade: "#94d5ac", amber: "#ffca7c", rose: "#f1a4ac", sky: "#95d5ed", violet: "#d0b3fa" };
export const shapes = { oval: "●", point: "◆", lobed: "✤" };
export type Mark = { id: string; code: string; color: keyof typeof colors; shape: keyof typeof shapes; present: boolean };
export type Tree = {
  id: string; point_id: string; title: string; species: ForestSpecies;
  ar_offset?: ForestOffset | null;
  location?: ActivityLocation | null;
  zone?: "plant" | "observe";
  author: Mark; partner: Mark | null; invited: Mark | null;
  created_at: string; last_active_at: string; leaf_count: number; growth: number; flowering: boolean;
  wilted: boolean; unread: number; watered: boolean;
  watered_today: boolean; owner_returned: boolean; mine: boolean;
};
export type Leaf = {
  id: string; tree_id: string; author: Mark; content: string | null;
  status?: string; hidden?: boolean; sealed?: boolean;
  size: number; created_at: string; open_at: string | null;
  media_type: "image" | "audio" | null; media_url: string | null;
};
export type ForestSnapshot = {
  planted_tree_id?: string;
  me: Mark; here: Mark[]; trees: Tree[]; leaves: Leaf[]; notices: string[];
  server_time: string;
};

function validMark(mark: Mark) {
  return !!mark && typeof mark.id === "string" && typeof mark.code === "string"
    && Object.hasOwnProperty.call(colors, mark.color) && Object.hasOwnProperty.call(shapes, mark.shape);
}

export function parseSnapshot(value: unknown): ForestSnapshot {
  const item = value as ForestSnapshot;
  const count = (n: number) => Number.isInteger(n) && n >= 0;
  if (!item || !validMark(item.me) || !Number.isFinite(Date.parse(item.server_time)) ||
    !Array.isArray(item.trees) || !item.trees.every(tree => tree && typeof tree.id === "string" &&
      (tree.location == null || (tree.id === tree.point_id && validActivityLocation(tree.location) &&
        (tree.zone === undefined || tree.zone === "plant" || tree.zone === "observe"))) &&
      (tree.ar_offset == null || (Number.isFinite(tree.ar_offset.east) && Number.isFinite(tree.ar_offset.north) &&
        Math.hypot(tree.ar_offset.east, tree.ar_offset.north) <= 100)) &&
      typeof tree.title === "string" && FOREST_SPECIES.includes(tree.species) && validMark(tree.author)
      && (!tree.partner || validMark(tree.partner)) && (!tree.invited || validMark(tree.invited)) &&
      count(tree.leaf_count) && count(tree.unread) && Number.isFinite(tree.growth) &&
      typeof tree.last_active_at === "string" && typeof tree.created_at === "string") ||
    !Array.isArray(item.leaves) || !item.leaves.every(leaf => leaf && typeof leaf.id === "string" &&
      typeof leaf.tree_id === "string" && typeof leaf.created_at === "string" && Number.isFinite(leaf.size) && validMark(leaf.author) && (!leaf.media_url || typeof leaf.media_url === "string")) ||
    !Array.isArray(item.notices)) throw new Error("林路数据有误，请下拉刷新。");
  // Project only active fields so snapshots from older servers also display
  // each tree independently in the list, on the map and in 3D.
  const trees = item.trees.filter((t: Tree & { hidden?: boolean; status?: string }) =>
    !t.hidden && (t.status == null || t.status === "visible")).map(t => ({
    id: t.id, point_id: t.point_id, title: t.title, species: t.species, ar_offset: t.ar_offset, location: t.location, zone: t.zone,
    author: t.author, partner: t.partner, invited: t.invited, mine: t.mine, created_at: t.created_at, last_active_at: t.last_active_at,
    leaf_count: t.leaf_count, growth: t.growth, flowering: t.flowering, wilted: t.wilted, unread: t.unread,
    watered: t.watered, watered_today: t.watered_today, owner_returned: t.owner_returned,
  }));
  return { server_time: item.server_time, me: item.me, here: Array.isArray(item.here) ? item.here.filter(validMark) : [], notices: item.notices, planted_tree_id: item.planted_tree_id,
    trees, leaves: item.leaves };
}

export const pad = (n: number) => String(n).padStart(2, "0");
export function shortDate(date: Date) {
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}
export function stamp(iso: string) {
  const date = new Date(iso);
  return shortDate(date) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

/** Recent moments read as a conversation. Older ones keep their date. */
export function ago(iso: string, now: number) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return minutes + " 分钟前";
  return minutes < 1440 ? Math.floor(minutes / 60) + " 小时前" : stamp(iso);
}

// Recent leaves appear in the crown with the same color, size and shape as in AR.
const leafSpots = [[38,24,-30],[67,34,32],[21,49,-44],[56,14,25],[70,58,38],[37,55,-32],[87,45,60],[15,35,-70],[54,40,15]];
const zoneStyle = {
  plant: { name: "树与地点", color: "#23734c" },
  observe: { name: "仅观察", color: "#92611e" },
  forbid: { name: "禁种", color: "#b13936" },
};

type Site = ActivityPoint & { latitude: number; longitude: number; forest: NonNullable<ActivityPoint["forest"]> };
function isSite(point: ActivityPoint): point is Site {
  return !!point.forest && Object.hasOwnProperty.call(zoneStyle, point.forest.zone) && validActivityLocation(point);
}

// Independent trees only exist in this placement. Project their saved roots
// onto the map without adding them to the organizer's reusable points.
export function forestPoints(activity: ActivityPlacement, snapshot: ForestSnapshot): ActivityPoint[] {
  const points = activity.points.slice();
  const ids = new Set(points.map(point => point.id));
  for (const tree of snapshot.trees) {
    if (!tree.location || ids.has(tree.id)) continue;
    ids.add(tree.id);
    points.push({
      id: tree.id, point_id: tree.id, name: tree.title, description: null, image_url: null, reward_url: null,
      latitude: tree.location.latitude, longitude: tree.location.longitude,
      forest: { zone: tree.zone ?? "plant", radiusMeters: 0, capacity: 1 },
    });
  }
  return points;
}

function listSites(points: ActivityPoint[], trees: Tree[], fix: ForestFix | null) {
  const sites = points.filter(isSite);
  const occupants = new Map<string, Tree[]>();
  for (const tree of trees) {
    const list = occupants.get(tree.point_id) ?? [];
    list.push(tree);
    occupants.set(tree.point_id, list);
  }
  return sites.map(p => {
    const mark = zoneStyle[p.forest.zone];
    const users = occupants.get(p.id) ?? [];
    const distance = activityDistance(fix, p);
    const radius = p.forest.zone === "plant" ? 0 : p.forest.radiusMeters;
    return { id: p.id, name: p.name, latitude: p.latitude, longitude: p.longitude,
      zone: p.forest.zone, zoneLabel: mark.name, color: mark.color, radius,
      meters: distance, distance: distanceText(distance), count: users.length, author: users[0]?.author ?? null };
  }).sort((a,b) => (a.meters ?? 0) - (b.meters ?? 0));
}

export type Plot = ReturnType<typeof listSites>[number];

export function plantingIssue(activity: ActivityPlacement, fix: ForestFix) {
  const tolerance = activity.config.maxAccuracyMeters ?? 15;
  if (fix.accuracy > tolerance) return "定位误差约 " + Math.ceil(fix.accuracy) + " 米，需在 " + tolerance + " 米以内。请走到开阔处，并允许使用精确位置。";
  if (activity.points.filter(isSite).some(p => p.forest.zone !== "plant" &&
    activityDistance(fix, p)! <= p.forest.radiusMeters + fix.accuracy)) return "你可能位于观察区或禁种区，请在安全的公共区域重试。";
  if (activity.location && activity.radius_meters &&
    (activityDistance(fix, activity.location) ?? Infinity) + fix.accuracy > activity.radius_meters) return "请在活动范围内种树。";
  return "";
}

export function forestMap(sites: Plot[], focusId: string, center: ActivityLocation | null = null) {
  const focus = sites.find(p => p.id === focusId) ?? sites[0];
  if (!focus && !center) return null;
  const positions = new Map(sites.map(p => [p.id, mapPosition(p)]));
  const markers = sites.map((p, i) => {
    const mark = p.author;
    const prefix = mark ? shapes[mark.shape] + mark.code + " " : "";
    return { ...positions.get(p.id), id: i + 1, width: 14, height: 14,
      iconPath: "/pages/forest/pin.svg",
      callout: { content: prefix + p.name.slice(0, 10) + (p.count ? " · " + p.count : ""),
        display: p.id === focus.id || sites.length <= 5 ? "ALWAYS" : "BYCLICK",
        color: "#ffffff", bgColor: p.color, fontSize: 12,
        borderColor: mark?.present ? "#d8ff80" : "#ffffff", borderWidth: mark?.present ? 3 : 1,
        borderRadius: 8, padding: 6 } };
  });
  return {
    ...mapPosition(focus ?? center!), markers, circles: sites.filter(p => p.radius > 0).map(p => ({
      ...positions.get(p.id), radius: p.radius, color: p.color + "bb", fillColor: p.color + "30", strokeWidth: 1 })),
  };
}

/** Trees this visitor planted, tends, watered or wrote on. Only these count as news. */
function involvement({ me, trees, leaves }: Pick<ForestSnapshot, "me" | "trees" | "leaves">) {
  const shared = trees.filter(t => t.invited?.id === me.id || t.partner?.id === me.id || t.mine && (t.partner || t.invited));
  const replied = new Set(leaves.filter(l => l.author.id === me.id).map(l => l.tree_id));
  const joined = trees.filter(t => t.mine || t.watered || replied.has(t.id) || shared.includes(t));
  return { shared, replied, unread: joined.reduce((sum, t) => sum + t.unread, 0),
    invites: shared.filter(t => t.invited?.id === me.id).length };
}

export function forestNews(snapshot: ForestSnapshot) {
  const { unread, invites } = involvement(snapshot);
  return unread + invites;
}

// A blank box is hard to start with. These only fill the input and are never sent on their own.
const openers = {
  own: ["今天路过这里，心情不错", "第一次来，想记住此刻"],
  other: ["你好，我也刚好路过", "我也喜欢这里", "祝你今天顺利"],
};

function treeView(t: Tree, locations: Map<string, Plot>, snapshot: ForestSnapshot) {
  const site = locations.get(t.point_id);
  const birthday = shortDate(new Date(t.created_at));
  const today = shortDate(new Date(snapshot.server_time));
  const anniversary = t.species === "memory" && birthday !== today && birthday.slice(5) === today.slice(5);
  return { ...t, readOnly: site?.zone !== "plant", point: t.location ? "AR 落点" : site?.name ?? "原地点", distance: site?.distance ?? "",
    time: ago(t.last_active_at, Date.parse(snapshot.server_time)), since: birthday, anniversary,
    partnerMe: t.partner?.id === snapshot.me.id, invitedMe: t.invited?.id === snapshot.me.id,
    canPair: t.species === "memory" || t.species === "dialogue",
    growthPercent: Math.round(t.growth * 100) };
}
export type Panel = "browse" | "tree" | "plant" | "profile" | "person";
export type Tab = "discover" | "mine";
export interface Selection {
  tab: Tab; panel: Panel; pointId: string; treeId: string; personId: string;
  mineGroup: string; limit: number;
}

export function defaultSelection(tab: Tab = "discover"): Selection {
  return { tab, panel: "browse", pointId: "", treeId: "", personId: "", mineGroup: "own", limit: 20 };
}

export function forestView(activity: ActivityPlacement, snapshot: ForestSnapshot, fix: ForestFix | null, selection: Selection, points = forestPoints(activity, snapshot)) {
  const { treeId, personId, mineGroup, tab, panel, pointId, limit } = selection;
  const { me, notices } = snapshot;
  const known = new Set(points.filter(p => p.forest && p.forest.zone !== "forbid").map(p => p.id));
  const trees = snapshot.trees.filter(t => known.has(t.point_id));
  const allowed = new Set(trees.map(t => t.id));
  const leaves = snapshot.leaves.filter(l => allowed.has(l.tree_id) && !l.hidden && (!l.status || l.status === "visible"));
  const sites = listSites(points, trees, fix);
  const locations = new Map(sites.map(p => [p.id, p]));
  const view = (t: Tree) => treeView(t, locations, snapshot);
  const activeSite = pointId && locations.has(pointId) ? { ...locations.get(pointId)!,
    description: activity.points.find(p => p.id === pointId)?.description ?? null } : null;
  const tree = trees.find(t => t.id === treeId);
  const current = tree ? view(tree) : null;
  const selected = tree ? leaves.filter(l => l.tree_id === treeId)
    .sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id)) : [];
  const byPerson = new Map<string, Mark>();
  const own = new Set(trees.filter(t => t.mine).map(t => t.id));
  const { shared, replied, unread, invites } = involvement({ me, trees, leaves });
  for (const leaf of [...leaves].reverse()) if (leaf.author.id !== me.id && own.has(leaf.tree_id)) byPerson.set(leaf.author.id, leaf.author);
  const person = byPerson.get(personId) ?? trees.find(t => t.author.id === personId)?.author ??
    leaves.find(l => l.author.id === personId)?.author ?? null;
  const browsable = panel === "person" ? trees.filter(t => t.author.id === personId) :
    tab === "mine" ? mineGroup === "own" ? trees.filter(t => t.mine) : mineGroup === "shared" ? shared :
      mineGroup === "replied" ? trees.filter(t => replied.has(t.id)) : trees.filter(t => t.watered) :
      trees.filter(t => !pointId || t.point_id === pointId);
  const dist = (t: Tree) => locations.get(t.point_id)?.meters ?? Infinity;
  browsable.sort((a,b) => (tab === "discover" ? dist(a) - dist(b) : b.unread - a.unread) ||
    b.last_active_at.localeCompare(a.last_active_at));
  const now = Date.parse(snapshot.server_time);
  const isSealed = (l: Leaf) => !!l.sealed || (!!l.open_at && !(Date.parse(l.open_at) <= now));
  const latest = new Map<string, Leaf>();
  for (const l of leaves) if (l.content && !isSealed(l) && !((latest.get(l.tree_id)?.created_at ?? "") > l.created_at)) latest.set(l.tree_id, l);
  const zone = activity.location && activity.radius_meters ? [{ ...mapPosition(activity.location), radius: activity.radius_meters,
    color: "#355b9baa", fillColor: "#355b9b13", strokeWidth: 1 }] : [];
  const map = panel === "browse" && tab === "discover" ? forestMap(sites, pointId, activity.location) : null;
  if (map) map.circles.push(...zone);
  return {
    me, notices, sites, map, activeSite, current, person, here: snapshot.here,
    openers: current && !current.readOnly && !replied.has(current.id)
      ? openers[current.mine ? "own" : "other"].filter(text => text.length <= (activity.config.maxLength ?? 280)) : [],
    // The canopy uses the newest visible replies independently of list pagination.
    preview: panel === "tree" && tree ? { tree, leaves: selected.slice(0, 100).map(l => {
      const sealed = isSealed(l);
      return { author: l.author, size: sealed ? 1 : l.size, content: sealed ? null : l.content, sealed };
    }) } : null,
    canopy: selected.slice(0, leafSpots.length).map((leaf, i) => ({
      id: leaf.id, size: 8 + leaf.size * 2, color: colors[leaf.author.color], shape: leaf.author.shape, present: leaf.author.present,
      x: leafSpots[i][0], y: leafSpots[i][1], angle: leafSpots[i][2],
    })),
    leaves: selected.slice(0, limit).map(l => {
      const sealed = isSealed(l);
      return { ...l, own: l.author.id === me.id, date: ago(l.created_at, now), opens: l.open_at ? stamp(l.open_at) : "", sealed,
        content: sealed ? null : l.content, media_url: sealed ? null : l.media_url };
    }),
    moreLeaves: selected.length > limit, people: [...byPerson.values()], unread, invites,
    treeCount: trees.length, total: browsable.length, more: browsable.length > limit,
    items: browsable.slice(0, limit).map(t => {
      const last = latest.get(t.id);
      return { ...view(t), latest: last ? { content: last.content!, author: last.author } : null };
    }),
    partnerOptions: current?.mine && current.canPair && !current.partner && !current.invited
      ? [...new Map(selected.filter(l => !isSealed(l) && l.content && l.author.id !== me.id).map(l => [l.author.id, l.author])).values()] : [],
  };
}
