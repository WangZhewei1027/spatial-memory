/** Real team, scene and QR routes against a disposable PostGIS database. Only auth, bucket ACL and the worker are stubbed. */
import assert from "node:assert/strict";
import { mock } from "node:test";
import { randomUUID } from "node:crypto";
import OSS from "ali-oss";
import { Client } from "pg";
import { assertServicesDatabase, cleanupServicesFixture, fixtureIds, seedServicesFixture } from "./test-content-model-services-fixture";
import { installRouteStubs } from "./test-support/install-route-stubs";
import type * as AuthStub from "./test-support/stub-auth-server";
import type { SceneDetailDto } from "../lib/content-model/contracts";
import type { VpsMapSummary } from "../lib/vps/contracts";

function jsonRequest(path: string, method = "GET", body?: unknown) {
  return new Request(new URL(path, "https://web.invalid"), {
    method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function result<T>(request: Promise<Response>, status: number): Promise<T> {
  const response = await request;
  const json = await response.json();
  assert.equal(response.status, status, JSON.stringify(json));
  return json as T;
}
type Data<T> = { data: T };

async function main() {
  assertServicesDatabase();
  await installRouteStubs();
  const auth = await import("../lib/auth/server") as unknown as typeof AuthStub;
  const as = (id: string | null) => auth.setStubSessionUser(id ? {id, email:null, name:null, emailVerified:true} : null);
  const { db } = await import("../lib/db");
  const maps = await import("../app/api/organizations/[id]/vps-maps/route");
  const complete = await import("../app/api/organizations/[id]/vps-maps/[version]/complete/route");
  const cloud = await import("../app/api/organizations/[id]/vps-maps/[version]/preview/route");
  const scenes = await import("../app/api/scenes/[id]/route");
  const copy = await import("../app/api/scenes/[id]/copy/route");
  const duplicate = await import("../app/api/content/duplicate/route");
  const preview = await import("../app/api/miniapp/scenes/preview/route");
  const locate = await import("../app/api/miniapp/scenes/localize/route");

  const f = fixtureIds(), team = f.organizations.team, foreign = f.organizations.foreign, scene = f.scenes.a;
  const owner = f.users.owner;
  const path = (org: string) => `/api/organizations/${org}/vps-maps`;
  const context = (id: string) => ({params:Promise.resolve({id})});
  const versionContext = (id: string, version: string) => ({params:Promise.resolve({id,version})});
  const calibration = {origin:[2,3,1], up:[0,1,0], xAxis:[1,0,0], metersPerUnit:0.5};
  const upload = (org: string, extra = {}) => maps.POST(jsonRequest(path(org), "POST", {
    name:"Office fixture", size:4096, calibration, ...extra,
  }), context(org));
  const prepare = (org: string, version: string) => complete.POST(jsonRequest(path(org)+"/"+version+"/complete","POST"), versionContext(org,version));
  const previewUrl = (org: string, version: string) => cloud.GET(jsonRequest(path(org)+"/"+version+"/preview"), versionContext(org,version));
  const list = (org: string) => maps.GET(jsonRequest(path(org)), context(org));
  const save = (expectedLockVersion: number, content: object) => scenes.PATCH(jsonRequest("/api/scenes/"+scene, "PATCH", { expectedLockVersion, ...content }), context(scene));
  const qr = (caps: object = {}) => preview.POST(jsonRequest("/api/miniapp/scenes/preview","POST", {scene_id:scene, organization_id:team, ...caps}));
  function frame(version: string, size = 4096, query: Record<string,string> = {}) {
    const params = new URLSearchParams({organization_id:team,scene_id:scene,version_id:version,frame_id:"phone-1",width:"64",height:"64",fx:"32",fy:"32",cx:"32",cy:"32",...query});
    return locate.POST(new Request("https://web.invalid/api/miniapp/scenes/localize?"+params, {
      method:"POST",headers:{"Content-Type":"application/octet-stream"},body:new Uint8Array(size).fill(11),
    }));
  }

  // signatureUrlV4 is the real SDK implementation using these test-only keys. No bucket is contacted.
  Object.assign(process.env,{OSS_REGION:"oss-cn-shanghai",OSS_BUCKET:"vps-public-fixture",VPS_OSS_BUCKET:"vps-private-fixture",
    ALIBABA_CLOUD_ACCESS_KEY_ID:"fixture-ak",ALIBABA_CLOUD_ACCESS_KEY_SECRET:"fixture-sk",
    VPS_WORKER_URL:"https://vps-worker.invalid",VPS_WORKER_TOKEN:"fixture-token"});
  const acl = mock.method(OSS.prototype,"getBucketACL", async () => ({acl:"private"}));
  const pose = [[1,0,0,2],[0,1,0,3],[0,0,1,4]];
  const signed = (input: string, filename: string, worker = false) => {
    const url = new URL(input), network = worker && process.env.OSS_INTERNAL === "true" ? "-internal" : "";
    assert.equal(url.hostname,`vps-private-fixture.oss-cn-shanghai${network}.aliyuncs.com`);
    assert.ok(url.pathname.endsWith("/"+filename)); assert.ok(url.searchParams.has("x-oss-signature"));
    return url;
  };
  const prepares: string[] = [], localizations: string[] = [];
  const refreshes: (string | null)[] = [];
  let prepareStatus = 200, wrongFrame = false, wrongMap = false, locateFailure: [number, string] | null = null;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input,init), url = new URL(request.url);
    const elastic = url.pathname.endsWith("/localize") && process.env.VPS_LOCALIZE_URL;
    assert.equal(url.origin,elastic || process.env.VPS_WORKER_URL);
    assert.equal(request.headers.get("Authorization"),elastic ? "Bearer elastic-token" : "Bearer fixture-token");
    if (url.pathname.endsWith("/prepare")) {
      prepares.push(url.pathname);
      const {sourceUrl,indexPutUrl,previewPutUrl,densePreviewPutUrl} = await request.json();
      const source = signed(sourceUrl,"source.zip",true);
      assert.equal(signed(indexPutUrl,"index.bin",true).pathname,source.pathname.replace("source.zip","index.bin"));
      assert.equal(signed(previewPutUrl,"points.json",true).pathname,source.pathname.replace("source.zip","points.json"));
      assert.equal(signed(densePreviewPutUrl,"points.ply",true).pathname,source.pathname.replace("source.zip","points.ply"));
      return Response.json({pointCount:3,imageCount:2},{status:prepareStatus});
    }
    assert.ok(url.pathname.endsWith("/localize"));
    localizations.push(url.pathname);
    const index = signed(request.headers.get("X-VPS-Index-Url") ?? "", "index.bin", true);
    assert.ok(index.pathname.startsWith(`/vps/${team}/`));
    assert.equal(request.headers.has("X-VPS-Source-Url"),false);
    refreshes.push(url.searchParams.get("refresh"));
    if (locateFailure) return Response.json({detail:locateFailure[1]},{status:locateFailure[0]});
    assert.equal(url.searchParams.get("fx"),"32");
    assert.deepEqual(new Uint8Array(await request.arrayBuffer()),new Uint8Array(4096).fill(11));
    return Response.json({ok:true,map_id:wrongMap ? f.run : url.pathname.split("/")[2],frame_id:wrongFrame ? "stale-frame" : "phone-1",map_from_camera:pose,private_index:index.href});
  };

  const client = new Client({connectionString:process.env.DATABASE_URL, application_name:"vps-route-test"});
  await client.connect();
  try {
    await seedServicesFixture(client,f);
    as(null); await result(list(team),401);
    as(f.users.viewer); await result(upload(team),403);
    as(owner);
    const first = (await result<Data<{id:string;uploadUrl:string;uploadHeaders:Record<string,string>}>>(upload(team),201)).data;
    const source = signed(first.uploadUrl,"source.zip");
    assert.equal(source.searchParams.get("x-oss-additional-headers"),"content-length");
    assert.equal(first.uploadHeaders["x-oss-forbid-overwrite"],"true");
    const getScene = async (id: string) => (await result<Data<SceneDetailDto>>(scenes.GET(jsonRequest("/api/scenes/"+id), context(id)),200)).data;
    const initial = await getScene(scene), pending = first.id;
    assert.deepEqual((await result<Data<VpsMapSummary[]>>(list(team),200)).data,[]);
    await result(previewUrl(team,pending),404);
    await result(save(initial.lock_version,{vpsMapVersionId:pending}),404);
    prepareStatus = 422; await result(prepare(team,pending),400);
    prepareStatus = 429; await result(prepare(team,pending),429);
    prepareStatus = 200;
    const ready = (await result<Data<VpsMapSummary>>(prepare(team,pending),200)).data;
    assert.equal(ready.revision,1); assert.equal(ready.pointCount,3); assert.deepEqual(ready.calibration,calibration);
    assert.deepEqual((await result<Data<VpsMapSummary>>(prepare(team,pending),200)).data,ready);
    assert.equal(prepares.length,3,"repeating a completed import reuses the committed revision");
    const links = (await result<Data<{url:string;denseUrl:string}>>(previewUrl(team,ready.id),200)).data;
    const previewJson = signed(links.url, "points.json"), previewPly = signed(links.denseUrl, "points.ply");
    assert.equal(previewPly.pathname, previewJson.pathname.replace("points.json", "points.ply"));
    assert.equal(previewJson.searchParams.get("x-oss-expires"), "300");
    assert.equal(previewPly.searchParams.get("x-oss-expires"), "300");
    as(f.users.viewer);
    assert.deepEqual((await result<Data<VpsMapSummary[]>>(list(team),200)).data,[ready]);
    await result(previewUrl(team,ready.id),403); await result(prepare(team,ready.id),403);
    as(f.users.foreign);
    assert.deepEqual((await result<Data<VpsMapSummary[]>>(list(foreign),200)).data,[]);
    await result(previewUrl(foreign,ready.id),404); await result(prepare(foreign,ready.id),404);
    const outside = (await result<Data<{id:string}>>(upload(foreign),201)).data;
    await result(prepare(foreign,outside.id),200);
    as(owner); await result(save(initial.lock_version,{vpsMapVersionId:outside.id}),404);
    console.log("PASS VPS team scope, private uploads, writer-only cloud, paired imports and retries");

    await result(qr(),200);
    const saved = (await result<Data<SceneDetailDto>>(save(initial.lock_version,{vpsMapVersionId:ready.id}),200)).data;
    assert.equal(saved.vps_map_version_id,ready.id); assert.deepEqual(initial.document,saved.document);
    await result(upload(team,{mapId:ready.mapId}),400);
    const second = (await result<Data<{id:string;uploadUrl:string}>>(upload(team),201)).data;
    const sameName = (await result<Data<VpsMapSummary>>(prepare(team,second.id),200)).data;
    assert.equal(sameName.name,ready.name);
    assert.equal(sameName.revision,1);
    assert.notEqual(sameName.mapId,ready.mapId);
    assert.notEqual(sameName.id,ready.id);
    assert.notEqual(signed(second.uploadUrl,"source.zip").pathname,source.pathname);
    assert.deepEqual((await result<Data<VpsMapSummary[]>>(list(team),200)).data,[sameName,ready]);
    assert.equal((await getScene(scene)).vps_map_version_id,ready.id);
    console.log("PASS same-name uploads create independent maps and preserve the saved scene binding");
    await result(save(initial.lock_version,{vpsMapVersionId:null}),409);
    const copyId = (await result<Data<SceneDetailDto>>(copy.POST(jsonRequest("/api/scenes/"+scene+"/copy","POST",{}),context(scene)),201)).data.id;
    assert.equal((await getScene(copyId)).vps_map_version_id,ready.id);
    await client.query("update users set role='super_admin' where user_id=$1",[f.users.manager]);
    as(f.users.manager);
    const elsewhere = (await result<Data<{id:string}>>(duplicate.POST(jsonRequest("/api/content/duplicate","POST",{
      sourceType:"scene",sourceId:scene,targetOrganizationId:foreign,idempotencyKey:randomUUID(),
    })),201)).data;
    assert.equal((await getScene(elsewhere.id)).vps_map_version_id,null);
    as(null); await result(qr(),426);
    const manifest = await result<{vps:unknown}>(qr({supports_vps:true}),200);
    assert.deepEqual(manifest.vps,{versionId:ready.id,calibration});
    assert.doesNotMatch(JSON.stringify(manifest),/vps-private-fixture|source\.zip|x-oss-signature/);
    console.log("PASS scene binding, same-team copy, cross-team detachment and QR capability negotiation");

    await result(frame(ready.id,4096,{organization_id:foreign}),404);
    await result(frame(outside.id),409);
    await result(frame(ready.id,4097),413);
    await result(frame(ready.id,4095),400);
    await result(frame(ready.id,4096,{width:"4096"}),400);
    assert.equal(localizations.length,0);
    const response = await result(frame(ready.id),200);
    assert.deepEqual(response,{ok:true,frame_id:"phone-1",version_id:ready.id,map_from_camera:pose});
    assert.deepEqual(localizations,[`/maps/${ready.id}/localize`]);
    await result(frame(ready.id,4096,{refresh:"1"}),200);
    assert.deepEqual(refreshes,[null,"true"]);
    // Phones can use an elastic copy. Imports stay on the server, and only the worker gets internal addresses.
    Object.assign(process.env,{VPS_LOCALIZE_URL:"https://vps-elastic.invalid",VPS_LOCALIZE_TOKEN:"elastic-token",OSS_INTERNAL:"true"});
    await result(frame(ready.id),200);
    as(owner);
    const another = (await result<Data<{id:string;uploadUrl:string}>>(upload(team),201)).data;
    signed(another.uploadUrl,"source.zip");
    await result(prepare(team,another.id),200);
    signed((await result<Data<{url:string}>>(previewUrl(team,another.id),200)).data.url,"points.json");
    delete process.env.VPS_LOCALIZE_TOKEN; await result(frame(ready.id),503);
    delete process.env.VPS_LOCALIZE_URL; delete process.env.OSS_INTERNAL;
    // Waiting states keep the phone retrying with an explanation. An outdated map does not.
    for (const [failure, status, message] of [
      [[429,"Localization worker busy"],429,/排队/], [[503,"Map is loading"],503,/载入场景地图/],
      [[503,"Localization worker unavailable"],503,/暂不可用/], [[502,"Private map storage unavailable"],503,/暂不可用/],
      [[422,"Unsupported map index"],422,/重新上传/],
    ] as const) {
      locateFailure = [...failure];
      assert.match((await result<{error:string}>(frame(ready.id),status)).error,message);
    }
    locateFailure = null;
    wrongFrame = true; await result(frame(ready.id),502);
    wrongFrame = false; wrongMap = true; await result(frame(ready.id),502);
    as(owner);
    await result(save(saved.lock_version,{vpsMapVersionId:null}),200);
    assert.equal("vps" in await result<object>(qr(),200),false);
    await result(frame(ready.id),404);
    console.log("PASS bounded grayscale upload, selected-version routing, pose-only response and stale frames");
  } finally {
    acl.mock.restore();
    try { await cleanupServicesFixture(client,f); }
    finally { await Promise.all([client.end(),db.destroy()]); }
  }
}
main().catch(error => { console.error(error); process.exitCode=1; });
