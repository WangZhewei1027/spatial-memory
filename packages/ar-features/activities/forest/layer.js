const { THREE } = require("#host/three");
const { forestPoints, parseSnapshot } = require("#host/activities/forest/state");
const { forestDisplacement } = require("#host/activities/forest/location");
const { activityDistance, validActivityLocation, withinActivityScope } = require("#host/activity-state");
const { isCurrentActivityDiscovery } = require("#host/activities/discovery");
const { forestParticipantId } = require("#host/activities/forest/participant");
const { createTree, disposeForestNode } = require("./tree");
const { createOrbit } = require("./orbit");

const RANGE = 40, LIMIT = 10, MAX_LEAVES = 100, MAX_AGE_MS = 30000;
function freshLocation(gps) {
  return validActivityLocation(gps) && (gps.sampledAt == null ||
    (Number.isFinite(gps.sampledAt) && Date.now() - gps.sampledAt <= MAX_AGE_MS));
}
function inForest(activity, gps) {
  return activity?.type === "forest" && freshLocation(gps) && withinActivityScope(activity, gps);
}

function visiblePoint(point) {
  return validActivityLocation(point) && ["plant", "observe"].includes(point.forest?.zone);
}

function treeVector(point, offset, gps) {
  const visitor = forestDisplacement(point, gps);
  return { east: offset.east - visitor.east, north: offset.north - visitor.north };
}

function treeDistance(point, tree, gps) {
  if (!tree.ar_offset) return activityDistance(gps, point) ?? Infinity;
  const delta = treeVector(point, tree.ar_offset, gps);
  return Math.hypot(delta.east, delta.north);
}

function visibleTrees(activity, snapshot, gps, excluded, anchors) {
  if (!inForest(activity, gps)) return [];
  // A new planting owns its coordinates. Historical trees can still refer to
  // an organizer's point and its local AR offset.
  const points = new Map(forestPoints(activity, snapshot).filter(visiblePoint).map(point => [point.id, point]));
  const records = [];
  for (const tree of snapshot.trees) {
    if (tree.hidden || (tree.status != null && tree.status !== "visible")) continue;
    const hit = anchors?.get(tree.id);
    if (!hit && excluded?.has(tree.id)) continue;
    const point = points.get(tree.point_id);
    if (!point) continue;
    const distance = treeDistance(point, tree, gps);
    if (distance > RANGE) continue;
    records.push({ point, distance, activity, tree, hit, leaves: [], key: activity.id + "/" + tree.id });
  }
  // Only collect messages for trees that could fit into the shared AR budget.
  if (!records.length) return [];
  const candidates = records.sort(treeOrder).slice(0, LIMIT);
  const leaves = new Map(candidates.map(record => [record.tree.id, record.leaves]));
  const serverTime = Date.parse(snapshot.server_time);
  // Public snapshots are chronological. Never use a device clock to open a letter.
  for (let i = snapshot.leaves.length - 1; i >= 0; i--) {
    const leaf = snapshot.leaves[i];
    const list = leaves.get(leaf?.tree_id);
    if (!list || list.length >= MAX_LEAVES || !leaf.author || !Number.isFinite(leaf.size) || leaf.size < 1 || leaf.size > 5 ||
      leaf.hidden || (leaf.status != null && leaf.status !== "visible")) continue;
    const sealed = !!leaf.sealed || (leaf.open_at != null && !(Date.parse(leaf.open_at) <= serverTime));
    const content = !sealed && typeof leaf.content === "string" ? leaf.content.replace(/[\r\n\u2028\u2029]+/g, " ").trim() : null;
    list.push({ size: sealed ? 1 : leaf.size, author: leaf.author, content, sealed });
  }
  return candidates;
}

function treeOrder(a, b) {
  return Number(!!b.hit) - Number(!!a.hit) || a.distance - b.distance ||
    String(a.tree.created_at).localeCompare(String(b.tree.created_at)) || a.key.localeCompare(b.key);
}

// Fix an approximate geographic reference once per SLAM session. Movement of
// the phone then gives parallax; a later compass sample cannot rotate the grove.
function makeReference(gps, camera, heading) {
  const forward = camera.getWorldDirection(new THREE.Vector3());
  // When aiming at the ground, the top edge of the screen faces forward.
  if (Math.hypot(forward.x, forward.z) < .01) forward.setFromMatrixColumn(camera.matrixWorld, 1);
  const facing = Math.atan2(forward.x, -forward.z);
  return { gps: { ...gps }, origin: camera.position.clone(), facing,
    north: facing - (Number.isFinite(heading) ? heading : 0) * Math.PI / 180 };
}
function treePosition(record, reference) {
  const { gps, origin, north, facing } = reference, { point, tree, slot } = record;
  if (tree.ar_offset) {
    const delta = treeVector(point, tree.ar_offset, gps);
    const distance = Math.hypot(delta.east, delta.north);
    // Keep the saved bearing and distance, except when standing on the trunk.
    const yaw = distance < 0.15 ? facing : north + Math.atan2(delta.east, delta.north);
    const radius = Math.max(1.2, distance);
    return new THREE.Vector3(origin.x + Math.sin(yaw) * radius, origin.y - 1.42, origin.z - Math.cos(yaw) * radius);
  }
  const east = (point.longitude - gps.longitude) * Math.cos(gps.latitude * Math.PI / 180);
  const distance = activityDistance(gps, point);
  const yaw = distance < 3 ? facing : north + Math.atan2(east, point.latitude - gps.latitude);
  // Avoid placing a trunk through the camera at the point itself. Distribute
  // trees around the same site; offsets never change stored GPS.
  const radius = Math.max(3.6, distance) + Math.floor((slot + 1) / 4) * 1.75;
  const side = [0, 1, -1, 2, -2][slot % 5] * 1.68;
  return new THREE.Vector3(origin.x + Math.sin(yaw) * radius + Math.cos(yaw) * side,
    origin.y - 1.42, origin.z - Math.cos(yaw) * radius + Math.sin(yaw) * side);
}
// Several phones may report the same GPS fix. Keep established roots locked
// in the SLAM world, nudging only a new overlapping trunk in a staggered row.
function separateRoots(position, origin, trees) {
  const clear = () => {
    for (const { node } of trees.values()) if (node.position.distanceToSquared(position) < .8 ** 2) return false;
    return true;
  };
  if (clear()) return;
  const base = position.clone();
  const ahead = base.clone().sub(origin).setY(0).normalize();
  const right = new THREE.Vector3(-ahead.z, 0, ahead.x);
  for (let i = 1; i < LIMIT * 2; i++) {
    const row = Math.floor(i / 5);
    const side = [0, 1, -1, 2, -2][i % 5] + (row % 2) * .5;
    position.copy(base).addScaledVector(right, side * 1.2).addScaledVector(ahead, row * 1.3);
    if (clear()) return;
  }
  position.copy(base);
}

function fingerprint({ point, tree, leaves, slot, hit }) {
  return JSON.stringify([hit, slot, point.longitude, point.latitude, tree.ar_offset, tree.author, tree.title, tree.growth, tree.wilted,
    tree.flowering, leaves]);
}

function registerForestLayer({ layers, getLocation, getHeading, enabled, id, inScope, actions, onReset, placeAtHit }) {
  const trees = new Map(), queue = new Map();
  let reference, nextCheck = 0, lastUpdate = 0;
  function mount(node) { return layer.mount(node, { dispose: () => disposeForestNode(node) }); }
  function prune(keep) {
    for (const [id, record] of queue) if (!keep(record)) queue.delete(id);
    for (const [id, { record, node }] of trees) {
      if (keep(record)) continue;
      layer.remove(node); trees.delete(id);
    }
  }
  function reconcile(records) {
    lastUpdate = Date.now();
    records.sort(treeOrder);
    const desired = new Map(), sites = new Map();
    for (const record of records.slice(0, LIMIT)) {
      if (!record.tree.ar_offset) {
        const site = record.point.latitude.toFixed(5) + "/" + record.point.longitude.toFixed(5);
        record.slot = sites.get(site) || 0;
        sites.set(site, record.slot + 1);
      }
      // Rebuilding a crown after a reply must not move a displaced trunk.
      const mounted = trees.get(record.key);
      const previous = mounted?.record ?? queue.get(record.key);
      if (!record.hit && previous && !previous.hit && previous.point.latitude === record.point.latitude &&
        previous.point.longitude === record.point.longitude &&
        previous.tree.ar_offset?.east === record.tree.ar_offset?.east &&
        previous.tree.ar_offset?.north === record.tree.ar_offset?.north) {
        record.position = mounted?.node.position.clone() ?? previous.position;
      }
      record.fingerprint = fingerprint(record);
      desired.set(record.key, record);
    }
    // Reuse the reference across growth and leaf changes, but never carry
    // an old origin into a different grove or a fresh GPS acquisition.
    if (![...desired.values()].some(record => !record.hit && (record.position || trees.has(record.key)))) reference = null;
    prune(record => desired.get(record.key)?.fingerprint === record.fingerprint);
    queue.clear();
    const unplaced = [];
    for (const [key, record] of desired) {
      const current = trees.get(key);
      if (current) current.record = record;
      else if (record.position) queue.set(key, record);
      else unplaced.push(record);
    }
    // Rebuild changed crowns at their old positions before spacing new trunks.
    for (const record of unplaced) queue.set(record.key, record);
    return [...desired.values()];
  }
  function onFrame({ now, camera }) {
    if (!trees.size && !queue.size) return;
    const gps = getLocation();
    if (!freshLocation(gps)) {
      prune(() => false);
      reference = null;
      return;
    }
    if (now >= nextCheck) {
      nextCheck = now + 1000;
      const expired = Date.now() - lastUpdate > MAX_AGE_MS;
      prune(record => !expired && inScope(record.activity, gps) && treeDistance(record.point, record.tree, gps) <= RANGE);
      if (!trees.size && !queue.size) reference = null;
    }
    if (queue.size) {
      const record = queue.values().next().value;
      queue.delete(record.key);
      if (inScope(record.activity, gps) && treeDistance(record.point, record.tree, gps) <= RANGE) {
        const { node, label } = createTree(record.tree, record.leaves);
        if (record.hit) placeAtHit(node, record.hit);
        else {
          if (!reference) reference = makeReference(gps, camera, getHeading());
          node.position.copy(record.position || treePosition(record, reference));
          if (record.tree.location && !record.position) separateRoots(node.position, reference.origin, trees);
        }
        node.userData.forest = { placementId: record.activity.id, treeId: record.tree.id };
        if (mount(node)) {
          const orbit = record.leaves.length ? createOrbit(node, record.leaves, { limit: 4 }) : null;
          trees.set(record.key, { node, label, record, orbit });
        }
      }
    }
    for (const { label, orbit } of trees.values()) {
      label.lookAt(camera.position);
      orbit?.update(camera, now);
    }
  }
  const layer = layers.register({
    id, label: "林路", order: 30, depth: "shared", space: "world", lit: false, enabled,
    actions, onFrame,
    onPause() { layer.clear("pause"); },
    onReset() {
      reference = null; nextCheck = lastUpdate = 0;
      queue.clear(); trees.clear();
      onReset?.();
    },
  });
  return { layer, prune, reconcile, pickables: () => layer.active ? [...trees.values()].map(entry => entry.node) : [] };
}

// The planting camera already owns a selected activity and a server snapshot.
// Never consult the main AR page's current workspace or initiate discovery.
function registerNearbyForest(options) {
  const { layer, pickables, reconcile } = registerForestLayer({ ...options, id: "forest-nearby", inScope: inForest });
  function update(payload, anchors) {
    if (!layer.enabled) return [];
    if (!payload) { layer.clear(); return []; }
    const { activity, snapshot, excludeIds } = payload;
    const excluded = new Set(excludeIds);
    const records = visibleTrees(activity, snapshot, options.getLocation(), excluded, anchors);
    // The currently committed tree opens via its own action. Earlier hits are
    // listed and pickable like any nearby tree, without adding a GPS duplicate.
    return reconcile(records).filter(({ tree }) => !excluded.has(tree.id))
      .map(({ tree, distance }) => ({ treeId: tree.id, distance })).sort((a, b) => a.distance - b.distance);
  }
  return { layer, pickables, update };
}

function registerForest(options) {
  const { CONFIG } = require("#host/backend");
  const { submitForestAction } = require("#host/activities/forest/api");
  const { reportError } = require("#host/report-error");
  const { getLocation } = options;
  let sequence = 0;
  function inScope(activity, gps) {
    return CONFIG.organizationId && !CONFIG.sceneId && inForest(activity, gps) &&
      (!CONFIG.workspaceId || activity.workspace_id === CONFIG.workspaceId);
  }
  const { layer, pickables, reconcile, prune } = registerForestLayer({ ...options, id: "forest", inScope,
    actions: { availability: refresh }, onReset() { sequence = 0; } });
  async function refresh({ activities, discoverySequence }) {
    if (!isCurrentActivityDiscovery(discoverySequence) || discoverySequence <= sequence) return;
    sequence = discoverySequence;
    const gps = getLocation();
    // No site is required to plant, so nearby trees are discovered from
    // each active deployment's snapshot, even for a map with no points.
    const deployments = activities.filter(activity => inScope(activity, gps));
    const active = new Map(deployments.map(activity => [activity.id, activity]));
    prune(record => {
      const activity = active.get(record.activity.id);
      if (!activity || treeDistance(record.point, record.tree, gps) > RANGE) return false;
      record.activity = activity;
      if (record.tree.id === record.point.id && validActivityLocation(record.tree.location)) return true;
      const point = activity.points.find(p => p.id === record.point.id && visiblePoint(p));
      return point && point.longitude === record.point.longitude && point.latitude === record.point.latitude;
    });
    if (!deployments.length) return;
    const alive = layer.capture(), workspace = CONFIG.workspaceId, team = CONFIG.organizationId;
    const current = () => alive() && sequence === discoverySequence && isCurrentActivityDiscovery(sequence) &&
      workspace === CONFIG.workspaceId && team === CONFIG.organizationId;
    let participant;
    try { participant = await forestParticipantId(); }
    catch (error) {
      if (current()) { reconcile([]); reportError("forest.participant", error); }
      return;
    }
    if (!current()) return;
    const records = [];
    for (let i = 0; i < deployments.length; i += 3) {
      const groups = await Promise.all(deployments.slice(i, i + 3).map(async activity => {
        try {
          const result = await submitForestAction({ action: "view", placement_id: activity.id, participant_id: participant });
          return result.statusCode === 200 && current() ? visibleTrees(activity, parseSnapshot(result.data?.data), getLocation()) : [];
        } catch (error) {
          if (current()) reportError("forest.view", error, { placementId: activity.id });
          return [];
        }
      }));
      if (!current()) return;
      for (const group of groups) records.push(...group);
    }
    if (current()) reconcile(records);
  }
  // A tapped tree opens on this kind's own page, through its panel on the AR page.
  function pick(node) {
    return node.userData?.forest && node.parent === layer.root
      ? { moduleId: "forest", action: "open", payload: node.userData.forest } : null;
  }
  return { id: "forest", layer, pickables, pick };
}

module.exports = { registerForest, registerNearbyForest };
