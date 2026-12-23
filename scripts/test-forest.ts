/** Real routes and disposable PostGIS. No WeChat account, production media or live device required. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { Client } from "pg";
import sharp from "sharp";
import { assertServicesDatabase, cleanupServicesFixture, fixtureIds, seedServicesFixture } from "./test-content-model-services-fixture";
import { installRouteStubs } from "./test-support/install-route-stubs";
import type * as AuthStub from "./test-support/stub-auth-server";
import type { ForestRecordDto, PublicActivityDto } from "../lib/activities/contracts";
import type { forestCommand } from "../lib/activities/forest.server";
type Snapshot = Awaited<ReturnType<typeof forestCommand>>;

async function main() {
  assertServicesDatabase();
  await installRouteStubs();
  const auth = await import("../lib/auth/server") as unknown as typeof AuthStub;
  const { db } = await import("../lib/db");
  const { loadActor } = await import("../lib/content-model/access.server");
  const service = await import("../lib/activities/service.server");
  const publicList = await import("../app/api/miniapp/activities/route");
  const api = await import("../app/api/miniapp/forest/route");
  const standard = await import("../app/api/miniapp/activity-records/route");
  const media = await import("../app/api/miniapp/forest/media/[entry]/route");
  const manage = await import("../app/api/activities/[id]/forest/route");
  const adminMedia = await import("../app/api/activities/[id]/forest/media/[entry]/route");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const f = fixtureIds();
  const base = "http://localhost/api/";
  const request = (body: unknown, method = "POST") => new Request(base + "miniapp/forest", {
    method, body: JSON.stringify(body), headers: { "Content-Type": "application/json", "X-Real-IP": f.run },
  });
  try {
    await seedServicesFixture(client, f);
    const editor = await loadActor(db, f.users.editor);
    const as = (id?: string) => auth.setStubSessionUser(id ? { id, email: null, name: null, emailVerified: false } : null);
    const config = { wiltDays: 1, maxLength: 12 };
    const retiredConfig = { initialSeeds: 0, repliesPerSeed: 2 };
    await assert.rejects(service.createActivity(editor, f.organizations.team, {
      name: "旧设置", type: "forest", config: { initialSeeds: 1 },
    }), /initialSeeds/);
    let activity = await service.createActivity(editor, f.organizations.team, { name: "林路", type: "forest", config });
    const link = await service.createActivityPlacement(editor, activity.id, { workspaceId: f.workspaces.a, status: "active" });
    const context = { params: Promise.resolve({ id: activity.id }) };
    const coords = { user_lat: 31.2, user_lng: 121.5, accuracy: 3 };
    const site = (name: string, delta: number, zone: string, capacity = 10) => ({
      name, location: { latitude: 31.2 + delta, longitude: 121.5 }, forest: { zone, radiusMeters: 15, capacity },
    });
    const start = site("广场", 0, "plant");
    const starter = { title: "记忆树", species: "memory" };
    const points = [{ ...start, forest: { ...start.forest, starter } }, site("桥头", 0.00025, "plant", 1),
      site("观察", 0.001, "observe"), site("路口", 0.002, "forbid"), site("长椅", 0.00045, "plant")];
    const update = (data: object) => service.updateActivity(editor, activity.id, { expectedLockVersion: activity.lock_version, ...data });
    await assert.rejects(update({ config: { repliesPerSeed: 3 } }), /repliesPerSeed/);
    await assert.rejects(update({ points: [start, site("禁种", 0, "forbid")] }), /禁种/);
    await assert.rejects(update({ points: [{ ...start, forest: { ...start.forest, starter: { ...starter, species: "question", hook: "听见了吗" } } }] }), /记忆树/);
    activity = await update({ points });
    const [home, bridge, observation] = activity.points;
    const list = async (opt = ""): Promise<PublicActivityDto[]> => (await publicList.GET(new Request(base +
      "miniapp/activities?workspace_id=" + f.workspaces.a + opt))).json();
    assert.deepEqual(await list(), []);
    const setLegacyConfig = () => client.query("update activity set config=$1 where id=$2", [{ ...activity.config, ...retiredConfig }, activity.id]);
    const savedConfig = async (id: string) => (await client.query("select config from activity where id=$1", [id])).rows[0].config;
    await setLegacyConfig();
    const [published] = await list("&supports_forest=1");
    assert.equal(published.points[0].forest?.starter?.title, starter.title);
    assert.deepEqual(published.config, activity.config);
    assert.deepEqual((await service.getActivity(editor, activity.id)).config, activity.config);
    const alice = randomUUID(), bob = randomUUID(), third = randomUUID();
    const clients = new Map<string, string>([alice, bob, third].map(id => [id, randomUUID()]));
    const post = async (participant_id: string, action: string, options = {}, status = 200): Promise<Snapshot> => {
      const command = request({ participant_id, placement_id: link.id, action, idempotency_key: randomUUID(), ...options });
      command.headers.set("X-Real-IP", clients.get(participant_id) ?? f.run);
      const response = await api.POST(command);
      const data = await response.json();
      assert.equal(response.status, status, action + " " + (data.error ?? ""));
      if (status === 200) {
        assert.ok(!JSON.stringify(data).includes(participant_id));
        const snapshot: Snapshot = data.data;
        for (const key of ["seeds", "inventory", "pending_seeds", "credits", "progress"]) assert.ok(!(key in snapshot));
        for (const tree of snapshot.trees) {
          for (const key of ["parent_id", "connected", "forest"]) assert.ok(!(key in tree));
        }
      }
      return data.data;
    };
    assert.equal((await standard.POST(request({ participant_id: alice, placement_id: link.id, kind: "danmaku",
      content: "bypass", user_lat: 31.2, user_lng: 121.5, idempotency_key: randomUUID() }))).status, 400);
    const starterId = (await post(alice, "view")).trees[0].id;
    assert.notEqual(starterId, home.id);
    const sitePlant = { ...coords, point_id: home.id, species: "memory" };
    await post(alice, "plant", { ...sitePlant, title: "回忆" }, 400);
    await post(alice, "plant", { ...sitePlant, hook: "听见了吗" }, 400);
    await post(alice, "plant", { ...sitePlant, accuracy: 33 }, 400);
    await post(alice, "plant", { ...sitePlant, accuracy: 0 }, 400);
    await post(alice, "plant", { ...sitePlant, user_lat: 31.201 }, 400);
    await post(alice, "plant", { ...sitePlant, user_lat: 31.20024, accuracy: 10 }, 400);
    await post(alice, "plant", { ...sitePlant, point_id: observation.id }, 400);
    await post(alice, "plant", { ...sitePlant, parent_id: starterId }, 400);
    await post(alice, "plant", { ...sitePlant, parent_id: null }, 400);
    await post(alice, "plant", { ...sitePlant, seeds: 100 }, 400);
    await post(alice, "plant", { ...sitePlant, species: "question" }, 400);
    const offset = { east: 1.25, north: -4 };
    for (const ar_offset of [null, {}, [1, 2], { east: "0", north: 0 }, { ...offset, y: 3 },
      { east: 101, north: 0 }, { east: 0, north: 8.11 }]) {
      await post(alice, "plant", { ...sitePlant, ar_offset }, 400);
    }
    // The phone is inside the site, but adding the fix error puts the hit outside it.
    await post(alice, "plant", { ...sitePlant, user_lat: 31.20022, ar_offset: { east: 0, north: 28 } }, 400);
    const original = activity.points.map(p => ({ id: p.id, name: p.name, location: p.location, forest: p.forest }));
    const buffer = original.map(p => p.id === observation.id ? { ...p, location: { latitude: 31.19982, longitude: 121.5 } } : p);
    activity = await update({ points: buffer });
    await post(alice, "plant", { ...sitePlant, ar_offset: offset }, 400);
    await post(alice, "plant", { ...coords, ar_offset: offset }, 400);
    activity = await update({ points: original, location: { latitude: 31.200225, longitude: 121.5 }, radiusMeters: 29 });
    await post(alice, "plant", { ...sitePlant, ar_offset: { east: 0, north: -2 } }, 400);
    await post(alice, "plant", { ...coords, ar_offset: { east: 0, north: -2 } }, 400);
    activity = await update({ location: null, radiusMeters: null });
    const intent = { ...sitePlant, ar_offset: offset, idempotency_key: randomUUID() };
    const [first, replay] = await Promise.all([post(alice, "plant", intent), post(alice, "plant", intent)]);
    assert.equal(first.trees.length, 2);
    assert.deepEqual(first.trees, replay.trees);
    const tree_id = first.trees.find(t => t.mine)!.id;
    assert.equal(first.trees.find(t => t.mine)?.title, "记忆树");
    assert.equal(first.trees.find(t => t.mine)?.hook, null);
    assert.equal(first.planted_tree_id, tree_id);
    assert.equal(replay.planted_tree_id, tree_id);
    assert.equal((await post(alice, "view")).planted_tree_id, undefined);
    assert.deepEqual(first.trees.find(t => t.id === tree_id)?.ar_offset, offset);
    assert.equal(first.trees.find(t => t.id === starterId)?.ar_offset, null);
    assert.deepEqual((await post(third, "view")).trees.find(t => t.id === tree_id)?.ar_offset, offset);
    await post(alice, "plant", { ...intent, ar_offset: { ...offset, north: -3 } }, 409);
    await post(alice, "plant", { ...intent, parent_id: starterId }, 400);
    // A later boundary change must not keep projecting the tree into a restricted area.
    activity = await update({ points: buffer.map(p => p.id === observation.id ? { ...p,
      location: { latitude: 31.19984, longitude: 121.5 } } : p) });
    assert.equal((await post(alice, "view")).trees.find(t => t.id === tree_id)?.ar_offset, null);
    activity = await update({ points: original });
    console.log("PASS AR hit offsets, origin and target validation, margins, scope, new restrictions, replay and public projection");
    const compete = (participant_id: string) => api.POST(request({ ...sitePlant, action: "plant", participant_id, placement_id: link.id,
      point_id: bridge.id, user_lat: 31.20025, idempotency_key: randomUUID() }));
    assert.deepEqual((await Promise.all([compete(bob), compete(third)])).map(r => r.status).sort(), [200,400]);
    console.log("PASS forest discovery, legacy clients, safe sites, accuracy, concurrent capacity and idempotency");

    await post(bob, "mark", { code: "溪石", color: "sky", shape: "point" });
    await post(bob, "presence", coords);
    await post(alice, "presence", coords);
    const text = "沿着小路回到童年的家🌲";
    assert.equal(text.length, config.maxLength);
    const reply = { tree_id, content: "  " + text + "  ", ...coords };
    for (const content of [null, [], " ", "空\0字节", "\r开头", "结尾\n", "两\r\n行", "两\u2028行", "两\u2029行", text + "！"]) {
      await post(bob, "leaf", { ...reply, content }, 400);
    }
    for (const extra of [{ title: "标题" }, { branch: "童年" }, { answer: false }, { open_at: null }, { nutrient: true },
      { media: { mime: "image/png", base64: "YWJj" } }]) await post(bob, "leaf", { ...reply, ...extra }, 400);
    await post(bob, "leaf", { ...reply, content: "长".repeat(3000) }, 413);
    const message = { ...reply, idempotency_key: randomUUID() };
    const state = await post(bob, "leaf", message);
    assert.equal(state.leaves.length, 1);
    const leaf = state.leaves[0];
    assert.equal(leaf.content, text);
    assert.equal(leaf.branch, null);
    assert.equal(leaf.open_at, null);
    assert.equal(leaf.media_url, null);
    assert.equal(leaf.media_type, null);
    assert.equal(leaf.answer, false);
    assert.equal(leaf.nutrient, false);
    assert.equal(leaf.author.code, "溪石");
    assert.ok(leaf.onsite && leaf.size > 1 && leaf.author.present);
    assert.deepEqual((await post(bob, "leaf", message)).leaves, state.leaves);
    await post(bob, "leaf", { ...message, content: "重试修改" }, 409);
    const second = await post(bob, "leaf", reply);
    const tree = second.trees.find(t => t.id === tree_id)!;
    assert.equal(tree.leaf_count, 2);
    assert.equal(tree.growth, 2 * leaf.size / 24);
    const elsewhere = await post(bob, "leaf", { tree_id: starterId, content: "鸟鸣" });
    assert.deepEqual(elsewhere.trees.find(t => t.id === tree_id), tree);
    for (const action of ["collect", "exchange"]) {
      const response = await api.POST(request({ action, participant_id: bob, placement_id: link.id, idempotency_key: randomUUID(),
        ...(action === "exchange" ? { species: "memory" } : {}) }));
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /action/);
    }
    const garden = await post(alice, "view");
    assert.equal(garden.trees.find(t => t.id === tree_id)?.unread, 2);
    assert.equal((await post(alice, "read", { tree_id })).trees.find(t => t.id === tree_id)?.unread, 0);
    await post(alice, "nutrient", { leaf_id: leaf.id }, 400);
    await post(alice, "invite", { tree_id, person_id: leaf.author.id });
    await post(third, "accept", { tree_id }, 403);
    assert.ok((await post(bob, "accept", { tree_id })).trees.find(t => t.id === tree_id)?.partner);
    await post(alice, "convert", { tree_id, species: "route" }, 400);
    await post(bob, "leave", { tree_id });
    console.log("PASS single-line text only, UTF-16 limits, replay, marks, independent growth, reads and partner consent");

    // Seed historical formats directly in this disposable database. Public writes are text only.
    const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#008800" } }).jpeg().toBuffer();
    const legacyPhoto = { media_mime: "image/jpeg", media: photo };
    const addPhoto = (id: string) => db.updateTable("forest_entry").set(legacyPhoto).where("id", "=", id).execute();
    await addPhoto(leaf.id);
    const legacy = { kind: "leaf", organization_id: f.organizations.team, placement_id: link.id, activity_id: activity.id,
      point_id: home.id, author_id: first.me.id, tree_id };
    const letter = await db.insertInto("forest_entry").values({ ...legacy, ...legacyPhoto, content: "密封信件",
      branch: "旧分支", answer: true, open_at: new Date(Date.now() + 3_600_000) }).returning("id").executeTakeFirstOrThrow();
    const sealed = await post(alice, "view");
    assert.doesNotMatch(JSON.stringify(sealed), /密封信件|旧分支/);
    const pendingLetter = sealed.leaves.find(l => l.id === letter.id)!;
    assert.equal(pendingLetter.content, null);
    assert.equal(pendingLetter.answer, false);
    assert.equal(pendingLetter.media_url, null);
    const read = (entry: string) => media.GET(new Request(base + "miniapp/forest/media/" + entry), { params: Promise.resolve({ entry }) });
    assert.equal((await read(letter.id)).status, 404);
    assert.equal((await read(leaf.id)).headers.get("Content-Type"), "image/jpeg");
    as(f.users.editor);
    const adminLetter = { params: Promise.resolve({ id: activity.id, entry: letter.id }) };
    assert.equal((await adminMedia.GET(new Request(base), adminLetter)).status, 404);
    assert.doesNotMatch(await (await manage.GET(new Request(base), context)).text(), /密封信件|旧分支/);
    as();
    await client.query("update forest_entry set open_at=now()-interval '1 second' where id=$1", [letter.id]);
    assert.equal((await read(letter.id)).status, 200);
    const opened = (await post(bob, "view")).leaves.find(l => l.id === letter.id)!;
    assert.equal(opened.content, "密封信件");
    assert.equal(opened.branch, "旧分支");
    assert.equal(opened.answer, true);
    assert.equal(opened.media_type, "image");
    const mp3 = execFileSync("ffmpeg", ["-v","error","-f","lavfi","-i","sine=frequency=440:duration=0.5","-f","mp3","pipe:1"]);
    const audio = await db.insertInto("forest_entry").values({ ...legacy, content: "铃声", media: mp3,
      media_mime: "audio/mpeg", nutrient_at: new Date() }).returning("id").executeTakeFirstOrThrow();
    assert.ok((await post(bob, "view")).leaves.some(l => l.id === audio.id && l.media_type === "audio" && l.nutrient));
    assert.equal((await media.GET(new Request(base, { headers: { Range: "bytes=0-7" } }), { params: Promise.resolve({ entry: audio.id }) })).status, 206);
    console.log("PASS legacy scheduled message secrecy, historic photos and audio byte ranges");

    const records = async (): Promise<ForestRecordDto[]> => (await (await manage.GET(new Request(base), context)).json()).data;
    const moderate = async (id: string, status: string, version = 1) => (await manage.PATCH(request({ id, status, expectedLockVersion: version }, "PATCH"), context)).status;
    assert.equal((await manage.GET(new Request(base), context)).status, 401);
    as(f.users.viewer);
    assert.equal(await moderate(leaf.id, "hidden"), 403);
    as(f.users.foreign);
    assert.equal((await manage.GET(new Request(base), context)).status, 404);
    as(f.users.editor);
    assert.equal(await moderate(leaf.id, "hidden"), 200);
    assert.equal((await read(leaf.id)).status, 404);
    assert.equal((await adminMedia.GET(new Request(base), { params: Promise.resolve({ id: activity.id, entry: leaf.id }) })).status, 200);
    assert.equal(await moderate(leaf.id, "visible"), 409);
    assert.equal(await moderate(leaf.id, "visible", 2), 200);
    assert.equal(await moderate(tree_id, "hidden"), 200);
    const hiddenReplay = await post(alice, "plant", intent);
    assert.equal(hiddenReplay.planted_tree_id, tree_id);
    assert.ok(!hiddenReplay.trees.some(t => t.id === tree_id));
    assert.ok(!(await post(bob, "view")).leaves.some(l => l.tree_id === tree_id));
    assert.equal((await read(leaf.id)).status, 404);
    assert.equal(await moderate(tree_id, "visible", 2), 200);
    const proposal = { ...coords, user_lat: 31.2006, name: "花坛", reason: "公共步道" };
    await post(bob, "propose", proposal, 400);
    assert.equal((await records()).some(r => r.kind === "proposal"), false);
    console.log("PASS activity permissions, moderation, media visibility and no new approval requests");

    await client.query("update users set role='super_admin' where user_id=$1", [f.users.manager]);
    const admin = await loadActor(db, f.users.manager);
    const { duplicateContent } = await import("../lib/content-model/duplicate.server");
    await setLegacyConfig();
    const copy = await duplicateContent(admin, { sourceType: "activity", sourceId: activity.id,
      targetOrganizationId: f.organizations.foreign, idempotencyKey: randomUUID() });
    const copied = await service.getActivity(admin, copy.id);
    assert.deepEqual(copied.config, activity.config);
    assert.deepEqual(await savedConfig(copy.id), activity.config);
    activity = await update({ name: "旧活动新名称" });
    assert.deepEqual(await savedConfig(activity.id), activity.config);
    assert.deepEqual(copied.points[0].forest, activity.points[0].forest);
    const other = await service.createActivityPlacement(admin, copy.id, { workspaceId: f.workspaces.foreign, status: "active" });
    const independent = await post(alice, "view", { placement_id: other.id });
    assert.equal(independent.trees.length, 1);
    assert.notEqual(independent.trees[0].id, starterId);
    assert.notEqual(independent.me.id, first.me.id);
    assert.deepEqual(independent.leaves, []);
    await post(alice, "leaf", { placement_id: other.id, tree_id, content: "跨投放" }, 404);
    console.log("PASS independent starter, identity and empty discussion in copied activity");

    // A historical tree can still be revived by watering.
    const dialogue = { id: (await post(alice, "plant", sitePlant)).planted_tree_id! };
    await client.query("update forest_entry set species='dialogue',content='旧树名',hook='旧问题',created_at=now()-interval '2 days' where id=$1", [dialogue.id]);
    assert.ok((await post(bob, "view")).trees.find(t => t.id === dialogue.id)?.wilted);
    const revived = await post(bob, "water", { tree_id: dialogue.id });
    const historical = revived.trees.find(t => t.id === dialogue.id)!;
    assert.equal(historical.title, "旧树名");
    assert.equal(historical.hook, "旧问题");
    assert.equal(historical.wilted, false);
    assert.equal(historical.watered_today, true);
    assert.equal(historical.growth, 1 / 12);
    await post(bob, "water", { tree_id: dialogue.id }, 400);
    await post(alice, "leaf", { tree_id: starterId, content: "钟声" });
    await post(third, "leaf", { tree_id: starterId, content: "风" });
    await post(alice, "convert", { tree_id: dialogue.id, species: "chronicle" }, 400);
    const converted = await post(alice, "convert", { tree_id: dialogue.id, species: "memory" });
    assert.equal(converted.trees.find(t => t.id === dialogue.id)?.species, "memory");
    await post(alice, "plant", { ...sitePlant, species: "ceremony" }, 400);
    const revised = activity.points.map(p => ({ id: p.id, name: p.name, location: p.location, forest: p.forest }));
    revised[0].location = { latitude: 31.20001, longitude: 121.5 };
    activity = await update({ points: revised });
    const movedTree = await post(alice, "view");
    assert.ok(movedTree.notices.some(n => n.includes("迁至")));
    assert.equal(movedTree.trees.find(t => t.id === tree_id)?.ar_offset, null);
    if (process.env.FOREST_MINI_RUNTIME === "1") {
      const { testForestMini } = await import("./test-support/forest-runtime");
      await testForestMini(f.organizations.team, f.workspaces.a, link.id, starterId);
    }
    const prior = await post(alice, "leaf", { ...reply, tree_id: starterId, content: "老主题" });
    const previousPhoto = prior.leaves.find(l => l.content === "老主题")!;
    await addPhoto(previousPhoto.id);
    assert.equal((await read(previousPhoto.id)).status, 200);
    activity = await update({ points: revised.map(p => p.id === home.id ? { ...p, forest: { ...p.forest, starter: null } } : p) });
    activity = await update({ points: revised });
    const replanted = await post(alice, "view");
    assert.equal((await read(previousPhoto.id)).status, 404);
    assert.equal(replanted.trees.find(t => t.title === starter.title)?.leaf_count, 0);
    assert.ok(!replanted.trees.some(t => t.id === starterId));
    assert.ok(replanted.trees.some(t => t.id === tree_id));
    activity = await update({ points: revised.slice(1) });
    assert.ok((await post(alice, "view")).notices.some(n => n.includes("归档")));
    assert.equal((await read(leaf.id)).status, 404);
    await service.updateActivityPlacement(editor, link.id, { expectedLockVersion: link.lock_version, status: "paused" });
    await post(alice, "view", {}, 404);
    console.log("PASS historical tree rescue, single-species conversion, relocation, archival and pause");

    let direct = await service.createActivity(editor, f.organizations.team, { name: "自由种树", type: "forest" });
    const map = await service.createActivityPlacement(editor, direct.id, { workspaceId: f.workspaces.a, status: "active" });
    const directPost = (participant: string, action: string, options = {}, status = 200) =>
      post(participant, action, { placement_id: map.id, ...options }, status);
    const change = async (data: object) => {
      direct = await service.updateActivity(editor, direct.id, { expectedLockVersion: direct.lock_version, ...data });
    };
    await directPost(alice, "plant", {}, 400);
    await directPost(alice, "plant", { ...coords, accuracy: 20 }, 400);
    await directPost(alice, "plant", { ...coords, ar_offset: { east: 0, north: 9 } }, 400);
    await directPost(alice, "plant", { ...coords, species: "route" }, 400);
    const simple = { ...coords, ar_offset: { east: 1, north: 2 }, idempotency_key: randomUUID() };
    const [single, repeated] = await Promise.all([directPost(alice, "plant", simple), directPost(alice, "plant", simple)]);
    const planted = single.trees[0];
    assert.equal(single.trees.length, 1);
    assert.equal(planted.id, repeated.planted_tree_id);
    assert.equal(planted.id, planted.point_id);
    assert.equal(planted.species, "memory");
    assert.equal(planted.title, "记忆树");
    assert.deepEqual(planted.ar_offset, { east: 0, north: 0 });
    assert.ok(planted.location && Math.abs(planted.location.latitude - 31.2000179864) < 1e-9);
    assert.ok(Math.abs(planted.location.longitude - 121.500010516) < 1e-8);
    const saved = await db.selectFrom("forest_entry").select(["point_id", "latitude", "longitude", "ar_east_m", "ar_north_m"])
      .where("id", "=", planted.id).executeTakeFirstOrThrow();
    assert.deepEqual(saved, { point_id: null, ...planted.location, ar_east_m: null, ar_north_m: null });
    await directPost(alice, "plant", { ...simple, ar_offset: { east: 2, north: 2 } }, 409);
    await directPost(bob, "plant", { ...coords, parent_id: planted.id }, 400);
    const again = await directPost(alice, "plant", coords);
    assert.equal(again.trees.length, 2);
    assert.notEqual(again.planted_tree_id, planted.id);
    const nearby = again.trees.find(t => t.id === again.planted_tree_id)!;
    assert.deepEqual(nearby.location, { latitude: 31.2, longitude: 121.5 });
    assert.equal(nearby.mine, true);
    assert.equal(again.trees.find(t => t.id === planted.id)?.unread, 0);
    assert.equal((await service.getActivity(editor, direct.id)).points.length, 0);
    const target = { tree_id: planted.id };
    const marked = await directPost(alice, "presence", coords);
    assert.ok(marked.me.present);
    await change({ location: { longitude: 121.5, latitude: 31.2 }, radiusMeters: 20 });
    await directPost(bob, "leaf", { ...target, content: "未定位" }, 400);
    await directPost(bob, "leaf", { ...target, ...coords, user_lat: 31.201, content: "范围外" }, 400);
    const leafy = await directPost(bob, "leaf", { ...coords, ...target, content: "你好" });
    assert.ok(leafy.leaves[0].onsite);
    await change({ location: null, radiusMeters: null });
    const attachment = leafy.leaves[0].id;
    assert.equal((await read(attachment)).status, 404);
    await addPhoto(attachment);
    assert.equal((await read(attachment)).status, 200);
    const watered = await directPost(bob, "water", target);
    await directPost(bob, "water", target, 400);
    assert.equal(watered.trees.find(t => t.id === nearby.id)?.growth, 0);
    const separate = await directPost(bob, "water", { tree_id: nearby.id });
    assert.equal(separate.trees.find(t => t.id === nearby.id)?.growth, 1 / 24);
    assert.deepEqual(separate.trees.find(t => t.id === planted.id), watered.trees.find(t => t.id === planted.id));
    const directContext = { params: Promise.resolve({ id: direct.id }) };
    const rows: ForestRecordDto[] = (await (await manage.GET(new Request(base), directContext)).json()).data;
    for (const id of [planted.id, attachment]) assert.deepEqual(rows.find(r => r.id === id)?.location, planted.location);
    assert.equal((await manage.PATCH(request({ id: planted.id, status: "hidden", expectedLockVersion: 1 }, "PATCH"), directContext)).status, 200);
    assert.equal((await read(attachment)).status, 404);
    const remaining = await directPost(alice, "view");
    assert.deepEqual(remaining.trees.map(t => t.id), [nearby.id]);
    assert.equal(remaining.trees[0].growth, 1 / 24);
    assert.equal(remaining.leaves.length, 0);
    assert.equal((await manage.PATCH(request({ id: planted.id, status: "visible", expectedLockVersion: 2 }, "PATCH"), directContext)).status, 200);
    await change({ points: [site("只看", 0, "observe")] });
    assert.equal((await directPost(bob, "view")).trees[0].zone, "observe");
    await directPost(bob, "leaf", { ...target, content: "不许" }, 400);
    assert.equal((await read(attachment)).status, 200);
    await change({ points: [site("不展示", 0, "forbid")] });
    assert.equal((await directPost(bob, "view")).trees.length, 0);
    assert.equal((await read(attachment)).status, 404);
    await change({ points: [], location: { longitude: 121.5, latitude: 31.21 }, radiusMeters: 20 });
    assert.equal((await directPost(bob, "view")).trees.length, 0);
    assert.equal((await read(attachment)).status, 404);
    await change({ location: null, radiusMeters: null });
    assert.equal((await directPost(alice, "plant", coords)).trees.length, 3);

    assert.equal((await directPost(bob, "view")).trees.length, 3);
    console.log("PASS repeated AR planting, independent trees, replay, root location, media, moderation and restrictions");

    // Strangers: opt-in presence, withdrawing words, an owner clearing a tree, private reports.
    await directPost(alice, "presence", coords);
    const met = await directPost(bob, "presence", coords);
    assert.deepEqual(met.here.map(m => m.id), [planted.author.id]);
    assert.deepEqual((await directPost(third, "view")).here, [], "people who did not light up see nobody");
    const say = async (who: string, content: string) =>
      (await directPost(who, "leaf", { ...target, content })).leaves.find(l => l.content === content)!.id;
    const mineToWithdraw = await say(bob, "写错了"), rude = await say(third, "不友善的话"), noise = await say(third, "广告");
    await directPost(alice, "remove", { entry_id: randomUUID() }, 404);
    await directPost(bob, "remove", { entry_id: rude }, 403);
    await directPost(bob, "remove", { entry_id: planted.id }, 403);
    await directPost(bob, "remove", { entry_id: mineToWithdraw, tree_id: planted.id }, 400);
    const withdrawal = { entry_id: mineToWithdraw, idempotency_key: randomUUID() };
    await directPost(bob, "remove", withdrawal);
    assert.ok(!(await directPost(bob, "remove", withdrawal)).leaves.some(l => l.id === mineToWithdraw));
    assert.equal((await db.selectFrom("forest_entry").select("id").where("id", "=", mineToWithdraw).execute()).length, 0, "a withdrawn message is erased");
    await directPost(bob, "report", { entry_id: rude });
    await directPost(bob, "report", { entry_id: rude }, 404);
    await directPost(third, "report", { entry_id: rude }, 400);
    assert.ok(!(await directPost(bob, "view")).leaves.some(l => l.id === rude));
    assert.ok((await directPost(alice, "view")).leaves.some(l => l.id === rude), "a report alone never hides content from others");
    assert.ok(!(await directPost(alice, "remove", { entry_id: noise })).leaves.some(l => l.id === noise));
    const reviewed: ForestRecordDto[] = (await (await manage.GET(new Request(base), directContext)).json()).data;
    assert.equal(reviewed.find(r => r.id === rude)?.reports, 1);
    assert.equal(reviewed.find(r => r.id === noise)?.status, "hidden");
    assert.equal(reviewed.find(r => r.id === noise)?.reports, 0);
    await directPost(bob, "report", { entry_id: planted.id });
    assert.ok(!(await directPost(bob, "view")).trees.some(t => t.id === planted.id));
    assert.ok(!(await directPost(alice, "remove", { entry_id: planted.id })).trees.some(t => t.id === planted.id));
    console.log("PASS mutual presence, withdrawn words, owner removal and private reports");

    // Browsing must not wait for a writer that holds the placement lock.
    const blocker = new Client({ connectionString: process.env.DATABASE_URL });
    await blocker.connect();
    try {
      await blocker.query("begin");
      await blocker.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", ["forest:" + map.id]);
      const crowd = await Promise.all(Array.from({ length: 6 }, () => {
        const newcomer = randomUUID();
        return Promise.all([directPost(newcomer, "view"), directPost(newcomer, "view")]);
      }));
      for (const [a, b] of crowd) assert.equal(a.me.id, b.me.id, "one device keeps one identity");
    } finally { await blocker.query("rollback"); await blocker.end(); }
    console.log("PASS concurrent first visits browse without queueing behind a writer");
  } finally {
    await cleanupServicesFixture(client, f);
    await client.end();
    await db.destroy();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
