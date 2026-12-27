/** The requests and state every AR player shares. A host passes the platform in; these tests pass a fake one. */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { createBackend } from "../packages/ar-data/backend";
import { createErrorReporter, visitorMessage } from "../packages/ar-data/errors";
import { createActivityDiscovery } from "../packages/ar-data/activities/discovery";
import { createKindTable, type ActivityKindRules } from "../packages/ar-data/activities/kinds";
import { createActivityParticipant, UUID } from "../packages/ar-data/activities/state";
import { danmakuKind } from "../packages/ar-data/danmaku/kind";
import { forestKind } from "../packages/ar-data/forest/kind";
import { createForestLocator, ForestLocationDenied } from "../packages/ar-data/forest/location";
import { createForestParticipant } from "../packages/ar-data/forest/participant";
import { shopKind } from "../packages/ar-data/shop/kind";
import type { ApiResponse, RequestOptions } from "../packages/ar-data/platform";

const root = new URL("../packages/ar-data/", import.meta.url);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function fakeHost(answer: (options: RequestOptions) => ApiResponse<unknown> | Error = () => ({ statusCode: 200, data: [] })) {
  const stored = new Map<string, unknown>(), requests: RequestOptions[] = [], reports: { source: string; message: string }[] = [];
  let aborted = 0;
  return {
    stored, requests, reports, aborted: () => aborted,
    host: {
      baseUrl: "https://example.test",
      storage: { get: (key: string) => stored.get(key), set: (key: string, value: unknown) => { stored.set(key, value); } },
      request: <T>(options: RequestOptions) => {
        requests.push(options);
        const result = answer(options);
        return { response: result instanceof Error ? Promise.reject(result) : Promise.resolve(result as ApiResponse<T>), abort: () => { aborted++; } };
      },
      reportError: (source: string, error: unknown) => { reports.push({ source, message: String((error as Error)?.message ?? error) }); },
    },
  };
}

test("no file of the package uses a platform object, and its generic files name no kind of activity", () => {
  const files = (directory: string): string[] => readdirSync(new URL(directory, root), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? files(`${directory}${entry.name}/`) : entry.name.endsWith(".ts") ? [`${directory}${entry.name}`] : []);
  const all = files("");
  assert.ok(all.includes("backend.ts") && all.includes("forest/state.ts"));
  for (const file of all) {
    const text = readFileSync(new URL(file, root), "utf8");
    assert.doesNotMatch(text, /\b(wx|window|document|navigator|localStorage|fetch|getCurrentPages)\s*[.(]/, `${file} reaches for a platform object`);
    // A kind lives in its own directory; `index.ts` is the list of modules.
    if (!/^(forest|danmaku|shop)\//.test(file) && file !== "index.ts") assert.doesNotMatch(text, /forest|danmaku|shop_checkin|林路|弹幕|打卡/i, `${file} names a kind`);
  }
});

test("the backend sends through the host, keeps the scan settings in its storage, and explains a failure to the visitor", async () => {
  const fake = fakeHost(options => options.url.includes("/activities") ? new Error("request:fail timeout") : { statusCode: 200, data: [] });
  const backend = createBackend(fake.host);
  backend.setConfig({ organizationId: uuid(1), workspaceId: uuid(2) });
  assert.deepEqual(fake.stored.get("config:scan:v1"), { organizationId: uuid(1), workspaceId: uuid(2), sceneId: undefined });
  assert.equal((fake.stored.get("config:scan:history:v1") as unknown[]).length, 1);
  // A second player on the same device starts from what the first one stored.
  assert.equal(createBackend(fake.host).CONFIG.workspaceId, uuid(2));

  await assert.rejects(backend.fetchActivities(uuid(2), uuid(1), ["skips_unknown_types=1"]), /网络较慢/);
  const request = fake.requests.at(-1)!;
  assert.match(request.url, /^https:\/\/example\.test\/api\/miniapp\/activities\?.*&skips_unknown_types=1$/);
  assert.equal(request.method, "GET");
  assert.equal(request.headers?.["Content-Type"], "application/json");
  assert.deepEqual(fake.reports, [{ source: "backend.request", message: "request:fail timeout" }]);
});

test("a locating request can be cancelled and its answer must belong to the frame that was sent", async () => {
  let frameId = "";
  const fake = fakeHost(options => {
    frameId = new URL(options.url).searchParams.get("frame_id")!;
    return { statusCode: 200, data: { frame_id: frameId, version_id: "v1", ok: true, map_from_camera: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]] } };
  });
  const backend = createBackend(fake.host), frame = { width: 2, height: 1, data: new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]).buffer };
  let task: { abort(): void } | undefined;
  const pose = await backend.locateSceneVpsFrame(uuid(3), uuid(1), "v1", frame, { fx: 1, fy: 1, cx: 1, cy: 0.5 }, value => { task = value; });
  assert.equal(pose?.length, 3);
  assert.deepEqual([...new Uint8Array(fake.requests[0].data as ArrayBuffer)], [255, 0], "the picture is sent as one gray byte per pixel");
  assert.match(String(fake.requests[0].headers?.["X-Client-Id"]), /^[A-Za-z0-9_-]{16,64}$/);
  task!.abort();
  assert.equal(fake.aborted(), 1);
  await assert.rejects(backend.locateSceneVpsFrame(uuid(3), uuid(1), "v2", frame, { fx: 1, fy: 1, cx: 1, cy: 0.5 }, () => {}), /与本次相机帧不符/);
});

test("optional focal fits cannot override the fixed-intrinsics pose or bypass the frame checks", async () => {
  const pose = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
  const fitted = [[1, 0, 0, 0.1], pose[1], pose[2]];
  let candidate: unknown;
  const fake = fakeHost(options => ({ statusCode: 200, data: {
    frame_id: new URL(options.url).searchParams.get("frame_id"), version_id: "v1", ok: true,
    map_from_camera: pose, focal_candidate: candidate,
  } }));
  const received: unknown[] = [];
  const backend = createBackend(fake.host);
  const query = (version = "v1") => backend.locateSceneVpsFrame(uuid(3), uuid(1), version,
    { width: 1, height: 1, data: new ArrayBuffer(4) }, { fx: 1, fy: 1, cx: 0.5, cy: 0.5 },
    () => {}, true, value => received.push(value));
  for (candidate of [undefined, null, { scale: 1.001 }, { scale: 1.1, map_from_camera: fitted },
    { scale: NaN, map_from_camera: fitted }, { scale: 0.95, map_from_camera: [[1]] }]) {
    assert.deepEqual(await query(), pose);
  }
  candidate = { scale: 0.95, map_from_camera: fitted, diagnostic: "discard" };
  await assert.rejects(query("stale"), /与本次相机帧不符/);
  assert.deepEqual(received, []);
  assert.deepEqual(await query(), pose);
  assert.deepEqual(received, [{ scale: 0.95, map_from_camera: fitted }]);
});

test("an error is reported once per minute, under the player's name, and never throws", () => {
  const posts: { url: string; body: Record<string, unknown> }[] = [], logged: string[] = [];
  const report = createErrorReporter({ client: "mobile-web", baseUrl: () => "https://example.test", post: (url, body) => { posts.push({ url, body }); },
    environment: () => ({ version: "1.2.3" }), route: () => "/ar", log: text => { logged.push(text); } });
  report("scene.soundtrack", new Error("cannot play"), { assetId: "a" });
  report("scene.soundtrack", new Error("cannot play"));
  assert.equal(posts.length, 1);
  assert.equal(logged.length, 2, "the platform's own log gets every report");
  assert.equal(posts[0].url, "https://example.test/api/errors");
  assert.equal(posts[0].body.method, "mobile-web:scene.soundtrack");
  assert.equal(posts[0].body.release, "mobile-web@1.2.3");
  assert.equal(posts[0].body.path, "/ar");
  for (let i = 0; i < 80; i++) report("loop", `failure ${i}`);
  assert.equal(posts.length, 50, "a launch sends at most fifty reports");
  createErrorReporter({ client: "x", baseUrl: () => { throw new Error("no address"); }, post() {}, environment: () => ({}), route: () => "/" })("x", "y");
  assert.equal(visitorMessage(new Error("活动已暂停"), "请稍后再试"), "活动已暂停");
  assert.equal(visitorMessage(new TypeError("x is not a function"), "请稍后再试"), "请稍后再试");
});

test("discovery sends each kind's flag, leaves out a kind it does not know, and applies answers in order", async () => {
  const kinds = createKindTable<ActivityKindRules>();
  for (const kind of [forestKind, danmakuKind, shopKind]) kinds.register(kind);
  assert.throws(() => kinds.register(forestKind), /Duplicate/);
  assert.deepEqual(kinds.all().map(kind => kind.type), ["danmaku", "shop_checkin", "forest"]);
  const item = (n: number, type: string) => ({ id: uuid(n), activity_id: uuid(20 + n), workspace_id: uuid(40), workspace_name: "Map", type, name: `Activity ${n}`,
    config: {}, location: null, radius_meters: null, points: [] });
  const flagsSeen: string[][] = [], reports: string[] = [];
  const discovery = createActivityDiscovery({
    activityDefinition: kinds.find, activityDefinitions: kinds.all,
    fetchActivities: async (_workspace, _team, flags) => { flagsSeen.push([...flags]); return { statusCode: 200, data: [item(1, "danmaku"), item(2, "treasure_hunt"), item(3, "shop_checkin")] }; },
    reportError: (source, error) => { reports.push(`${source}: ${(error as Error).message}`); },
  });
  const list = await discovery.requestActivities(uuid(41), uuid(40));
  assert.deepEqual(flagsSeen, [["skips_unknown_types=1", "supports_forest=1"]]);
  assert.deepEqual(list.map(activity => activity.type), ["danmaku", "shop_checkin"]);
  assert.deepEqual(reports, ["activities.unknownType: 未知的活动类型：treasure_hunt"]);
  assert.throws(() => discovery.parseActivityPlacements([{ ...item(1, "danmaku"), radius_meters: 10 }]), /活动范围格式错误/);

  const first = discovery.nextActivityDiscoverySequence(), second = discovery.nextActivityDiscoverySequence();
  assert.equal(discovery.acceptActivityDiscovery(second), true);
  assert.equal(discovery.acceptActivityDiscovery(first), false, "an older answer that arrives late is dropped");
});

test("participant ids come from the host's storage and random source", async () => {
  const fake = fakeHost();
  const first = createActivityParticipant(fake.host.storage)();
  assert.match(first, UUID);
  assert.equal(createActivityParticipant(fake.host.storage)(), first, "the id survives a restart");

  let asked = 0;
  const host = { storage: fake.host.storage, randomBytes: async (length: number) => { asked++; return new Uint8Array(length).fill(255); } };
  const forestParticipantId = createForestParticipant(host);
  const [a, b] = await Promise.all([forestParticipantId(), forestParticipantId()]);
  assert.equal(a, "ffffffff-ffff-4fff-bfff-ffffffffffff");
  assert.equal(a, b);
  assert.equal(asked, 1, "requests at the same time share one id");
  assert.notEqual(a, first, "ownership of trees never reuses the id sent in check-in requests");
  await assert.rejects(createForestParticipant({ storage: fakeHost().host.storage, randomBytes: () => Promise.reject(new Error("no")) })(), /无法生成林路印记/);
});

test("locating keeps the most accurate of up to three readings and tells a refusal apart", async () => {
  const readings = [80, 12, 30].map(accuracy => ({ latitude: 31.2, longitude: 121.5, accuracy, horizontalAccuracy: accuracy }));
  let reads = 0;
  const fix = await createForestLocator(async () => readings[reads++])(20);
  assert.equal(fix.accuracy, 12);
  assert.equal(reads, 2, "it stops once the target is met");
  await assert.rejects(createForestLocator(() => Promise.reject({ denied: true }))(), ForestLocationDenied);
  await assert.rejects(createForestLocator(() => Promise.reject(new Error("off")))(), error => !(error instanceof ForestLocationDenied) && /暂时无法定位/.test((error as Error).message));
  await assert.rejects(createForestLocator(async () => ({ latitude: 31.2, longitude: 121.5, accuracy: 0, horizontalAccuracy: 0 }))(), /定位精度未知/);
});
