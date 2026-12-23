/** Optional sibling runtime check. Only the platform transport, storage and entropy are substituted. */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { GET } from "../../app/api/miniapp/activities/route";
import { POST } from "../../app/api/miniapp/forest/route";

interface MiniRequest {
  url: string; method: string; data?: unknown;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error: Error): void;
}

export async function testForestMini(team: string, workspace: string, placement: string, starter: string) {
  const storage = new Map<string, unknown>();
  const wx = {
    getAccountInfoSync: () => ({ miniProgram: { envVersion: "develop" } }),
    getDeviceInfo: () => ({ platform: "devtools" }),
    getStorageSync: (key: string) => storage.get(key),
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    getRandomValues: (options: { length: number; success(value: { randomValues: ArrayBuffer }): void }) =>
      options.success({ randomValues: new Uint8Array(randomBytes(options.length)).buffer }),
    async request(options: MiniRequest) {
      try {
        const url = new URL(options.url);
        assert.equal(url.hostname, "127.0.0.1");
        const request = new Request(url, { method: options.method, body: JSON.stringify(options.data) });
        assert.ok(["/api/miniapp/activities", "/api/miniapp/forest"].includes(url.pathname));
        const response = url.pathname === "/api/miniapp/activities" ? await GET(request) : await POST(request);
        options.success({ statusCode: response.status, data: await response.json() });
      } catch (error) { options.fail(error as Error); }
    },
  };
  const require = createRequire(import.meta.url);
  const root = resolve("../spatial-memory-mini-program/miniprogram");
  Object.assign(globalThis, { wx });
  try {
    // The mini program keeps each kind of activity in its own directory; discovery is the one caller of the list.
    const activities = require(root + "/utils/activity-state.ts");
    const { requestActivities } = require(root + "/activities/discovery.ts");
    const backend = require(root + "/activities/forest/api.ts");
    const { forestParticipantId } = require(root + "/activities/forest/participant.ts");
    const forest = require(root + "/activities/forest/state.ts");
    const { forestOffset } = require(root + "/activities/forest/location.ts");
    const [activity] = await requestActivities(team, workspace);
    assert.equal(activity.id, placement);
    const participant_id = await forestParticipantId();
    assert.notEqual(participant_id, activities.activityParticipantId());
    const reply = await backend.submitForestAction({ action: "leaf", participant_id, tree_id: starter, placement_id: placement,
      content: "跨端回声", idempotency_key: activities.activityRequestKey() });
    assert.equal(reply.statusCode, 200);
    const snapshot = forest.parseSnapshot(reply.data.data);
    const view = forest.forestView(activity, snapshot, null, { ...forest.defaultSelection(), panel: "tree", treeId: starter });
    assert.ok(view.leaves.some((leaf: { content: string }) => leaf.content === "跨端回声"));
    assert.equal(view.current.id, starter);
    assert.ok(!("pending" in view) && !("credits" in view) && !("seeds" in view));
    const site = activity.points[0];
    const fix = { latitude: site.latitude, longitude: site.longitude, accuracy: 3 };
    const ar_offset = forestOffset(fix, fix, { right: 1, forward: 2, distance: Math.sqrt(5) }, 0);
    assert.deepEqual(ar_offset, { east: 1, north: 2 });
    const plant = () => backend.submitForestAction({ action: "plant", participant_id, placement_id: placement,
      user_lat: fix.latitude, user_lng: fix.longitude,
      accuracy: fix.accuracy, ar_offset, idempotency_key: activities.activityRequestKey() });
    const planted = await plant();
    assert.equal(planted.statusCode, 200);
    const another = await plant();
    assert.equal(another.statusCode, 200);
    const revisit = await backend.submitForestAction({ action: "view", participant_id, placement_id: placement });
    const refreshed = forest.parseSnapshot(revisit.data.data);
    const treeId = planted.data.data.planted_tree_id;
    assert.notEqual(another.data.data.planted_tree_id, treeId);
    assert.equal(refreshed.trees.filter((tree: { mine: boolean }) => tree.mine).length, 2);
    const current = forest.forestView(activity, refreshed, fix, { ...forest.defaultSelection(), panel: "tree", treeId }).current;
    assert.equal(current.id, treeId);
    assert.equal(current.point_id, treeId);
    assert.equal(current.title, "记忆树");
    assert.equal(current.readOnly, false);
    assert.deepEqual(current.ar_offset, { east: 0, north: 0 });
    assert.ok(current.location.latitude > fix.latitude && current.location.longitude > fix.longitude);
    console.log("PASS mini-program participant identity, repeated AR planting, offsets and view adapters with real Web routes and PostGIS");
  } finally { Reflect.deleteProperty(globalThis, "wx"); }
}
