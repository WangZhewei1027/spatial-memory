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
import type { VpsMapRecord, VpsMapSummary } from "../lib/vps/contracts";
import { sampleIndex, samplePoints } from "./test-support/vps-map-files";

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
  const version = await import("../app/api/organizations/[id]/vps-maps/[version]/route");
  const build = await import("../app/api/organizations/[id]/vps-maps/[version]/build/route");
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
  const builds: {id:string;attempt:string;source:{url:string;name:string;bytes:number};settings:object;put:Record<string,string>}[] = [];
  let buildStatus = 202;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input,init), url = new URL(request.url);
    if (url.origin === "https://vps-build.invalid") {
      assert.equal(url.pathname,"/build");
      assert.equal(request.headers.get("Authorization"),"Bearer build-token");
      assert.equal(request.headers.get("X-Fc-Invocation-Type"),"Async","the function keeps running after the website has its answer");
      if (buildStatus === 202) builds.push(await request.json());
      return new Response(null,{status:buildStatus});
    }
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
    const extra = url.searchParams.has("refresh")
      ? {focal_candidate:{scale:0.97,map_from_camera:pose,private_index:index.href}} : {};
    return Response.json({ok:true,map_id:wrongMap ? f.run : url.pathname.split("/")[2],frame_id:wrongFrame ? "stale-frame" : "phone-1",map_from_camera:pose,private_index:index.href,...extra});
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
    const response = await result<Record<string, unknown>>(frame(ready.id),200);
    assert.deepEqual(response,{ok:true,frame_id:"phone-1",version_id:ready.id,map_from_camera:pose});
    assert.deepEqual(localizations,[`/maps/${ready.id}/localize`]);
    const refreshed = await result(frame(ready.id,4096,{refresh:"1"}),200);
    assert.deepEqual(refreshed,{...response,focal_candidate:{scale:0.97,map_from_camera:pose}});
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

    // A video is uploaded as it is. The build function reports to storage, and reading its report moves the map on.
    Object.assign(process.env,{VPS_BUILD_URL:"https://vps-build.invalid",VPS_BUILD_TOKEN:"build-token"});
    const stored = new Map<string,unknown>();
    const missing = () => Object.assign(new Error("NoSuchKey"),{status:404});
    // Uploaded files are kept as bytes, reports of the build function as the value they hold.
    const bytesOf = (key: string) => { const value = stored.get(key); return value instanceof Uint8Array ? value : Buffer.from(JSON.stringify(value)); };
    const head = mock.method(OSS.prototype,"head", async (key: string) => {
      if (!stored.has(key)) throw missing();
      return {res:{headers:{"content-length":String(typeof stored.get(key) === "number" ? stored.get(key) : bytesOf(key).length)}}};
    });
    const get = mock.method(OSS.prototype,"get", async (key: string, options?: {headers?: {Range?: string}}) => {
      if (!stored.has(key)) throw missing();
      const range = /^bytes=(\d+)-(\d+)$/.exec(options?.headers?.Range ?? "");
      return {content:range ? Buffer.from(bytesOf(key).subarray(Number(range[1]),Number(range[2])+1)) : Buffer.from(bytesOf(key))};
    });
    const put = mock.method(OSS.prototype,"put", async (key: string, body: Buffer) => { stored.set(key,new Uint8Array(body)); return {}; });
    try {
      const video = (extra = {}) => maps.POST(jsonRequest(path(team),"POST",{kind:"video",name:"Office walk",size:281911516,fileName:"GS010210.360",ceilingHeight:2.8,...extra}),context(team));
      const library = async (org = team) => (await result<Data<VpsMapRecord[]>>(maps.GET(jsonRequest(path(org)+"?view=library"),context(org)),200)).data;
      const record = async (id: string) => (await result<Data<VpsMapRecord>>(version.GET(jsonRequest(path(team)+"/"+id),versionContext(team,id)),200)).data;
      const start = (id: string, org = team) => build.POST(jsonRequest(path(org)+"/"+id+"/build","POST"),versionContext(org,id));
      const change = (id: string, body: object) => version.PATCH(jsonRequest(path(team)+"/"+id,"PATCH",body),versionContext(team,id));
      as(f.users.viewer); await result(video(),403);
      as(owner);
      for (const bad of [{fileName:"notes.txt"},{size:20_000_000_001},{ceilingHeight:280},{calibration}]) await result(video(bad),400);
      const sent = (await result<Data<{id:string;uploadUrl:string;uploadHeaders:Record<string,string>}>>(video(),201)).data;
      const object = signed(sent.uploadUrl,"source.360").pathname.slice(1), prefix = object.replace("/source.360","");
      assert.equal(sent.uploadHeaders["Content-Type"],"application/octet-stream");
      assert.equal(new URL(sent.uploadUrl).searchParams.get("x-oss-expires"),"43200","a large video needs time to upload");
      let item = (await library()).find(map => map.id === sent.id)!;
      assert.deepEqual([item.state,item.source,item.sourceName,item.build,item.pointCount],["uploading","video","GS010210.360",null,null]);
      assert.equal((await result<Data<VpsMapSummary[]>>(list(team),200)).data.some(map => map.id === sent.id),false,"scenes can only choose finished maps");
      assert.match((await result<{error:string}>(start(sent.id),400)).error,/还没有上传完成/);
      // Next wraps an empty POST in a body stream, unlike new Request(..., {method:"POST"}).
      for (const headers of [new Headers(), new Headers({"Content-Type":"application/json","Content-Length":"0"})]) {
        const empty = new Request(new URL(path(team)+"/"+sent.id+"/build","https://web.invalid"), {method:"POST",headers,body:new Uint8Array()});
        assert.ok(empty.body);
        const reply = await result<{error:string}>(build.POST(empty,versionContext(team,sent.id)),400);
        assert.match(reply.error,/还没有上传完成/);
      }
      stored.set(object,281911515);
      await result(start(sent.id),400);
      stored.set(object,281911516);
      as(f.users.viewer); await result(start(sent.id),403);
      as(f.users.foreign); await result(start(sent.id,foreign),404);
      as(owner);
      buildStatus = 429; await result(start(sent.id),429);
      assert.equal((await record(sent.id)).state,"uploading","a refused job can be started again");
      buildStatus = 202;
      item = (await result<Data<VpsMapRecord>>(start(sent.id),200)).data;
      assert.deepEqual([item.state,item.build?.stage,item.build?.stalled],["building","starting",false]);
      const job = builds[0];
      assert.deepEqual([job.id,job.source.name,job.settings],[sent.id,"source.360",{"align.ceiling_height":2.8}]);
      assert.equal(signed(job.source.url,"source.360",true).pathname,"/"+object);
      for (const [name,file] of Object.entries({status:"status.json",index:"index.bin",points:"points.ply",manifest:"points.json",preview:"preview.jpg"}))
        assert.equal(signed(job.put[name],file,true).pathname,"/"+prefix+"/"+file);
      assert.equal(new URL(job.put.index).searchParams.get("x-oss-expires"),"64800","the last file is written hours later");
      await result(start(sent.id),200);
      assert.equal(builds.length,1,"asking again while the job is alive starts nothing");

      const report = (attempt: string, changes: object) => stored.set(prefix+"/status.json",{version:1,id:sent.id,attempt,state:"running",step:4,steps:9,
        stage:"sparse",label:"计算拍摄路线",progress:0.2,startedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),issues:[],...changes});
      report("an earlier attempt",{state:"failed"});
      assert.equal((await record(sent.id)).build?.stage,"starting","a report of another attempt is not this job's");
      report(job.attempt,{});
      item = await record(sent.id);
      assert.deepEqual([item.state,item.build?.stage,item.build?.step,item.build?.progress,item.build?.stalled],["building","sparse",4,0.2,false]);
      report(job.attempt,{updatedAt:new Date(Date.now()-600_000).toISOString()});
      assert.equal((await record(sent.id)).build?.stalled,true,"a job that stopped reporting can be started again");
      await result(start(sent.id),200);
      assert.equal(builds.length,2);
      report(builds[1].attempt,{state:"failed",issues:[{level:"fail",message:"画面太模糊",tip:"请走慢一点重新拍"},{level:"note",message:"ignored"}]});
      item = await record(sent.id);
      assert.deepEqual([item.state,item.build?.issues],["failed",[{level:"fail",message:"画面太模糊",tip:"请走慢一点重新拍"}]]);
      await result(change(sent.id,{calibration,expectedCalibration:item.calibration}),400);
      await result(start(sent.id),200);
      assert.equal(builds.length,3);
      assert.deepEqual([(await record(sent.id)).state,(await record(sent.id)).build?.stage],["building","starting"],"the failed report is of the attempt before");
      report(builds[2].attempt,{state:"ready",step:9,stage:"upload",progress:1,issues:[{level:"warn",message:"真实大小是估算的",tip:""}],
        result:{pointCount:40845,imageCount:137,areaMeters:[12,4.5],ceilingMeters:2.8,scaleSource:"ceiling_height",tests:45,located:45}});
      item = (await library()).find(map => map.id === sent.id)!;
      assert.deepEqual([item.state,item.pointCount,item.imageCount,item.build?.result?.areaMeters,item.sceneCount],["ready",40845,137,[12,4.5],0]);
      assert.ok(item.readyAt);
      const identity = {origin:[0,0,0],up:[0,1,0],xAxis:[1,0,0],metersPerUnit:1};
      assert.deepEqual(item.calibration,identity,"the build aligns the map itself");
      stored.delete(prefix+"/status.json");
      assert.equal((await record(sent.id)).state,"ready","the outcome is kept without the report");
      assert.equal((await result<Data<VpsMapSummary[]>>(list(team),200)).data.find(map => map.id === sent.id)?.pointCount,40845);
      signed((await result<Data<{denseUrl:string}>>(previewUrl(team,sent.id),200)).data.denseUrl,"points.ply");
      assert.equal(signed((await record(sent.id)).previewUrl ?? "","preview.jpg").searchParams.get("x-oss-expires"),"300");
      as(f.users.viewer);
      item = await record(sent.id);
      assert.deepEqual([item.state,item.pointCount,item.previewUrl],["ready",40845,null],"pictures of the place are for members who can edit");
      as(owner);
      console.log("PASS video upload, one job at a time, progress from storage, stalled and failed jobs, retry and completion");

      // Moving a map changes what the phone computes with: the scene's QR answer carries the new numbers.
      const moved = {origin:[1,0,-2],up:[0,1,0],xAxis:[0,0,1],metersPerUnit:1.05};
      as(f.users.viewer); await result(change(sent.id,{calibration:moved,expectedCalibration:identity}),403);
      as(owner);
      await result(change(sent.id,{}),400);
      await result(change(sent.id,{calibration:moved}),400);
      await result(change(sent.id,{calibration:{...moved,metersPerUnit:0},expectedCalibration:identity}),400);
      await result(change(sent.id,{calibration:moved,expectedCalibration:{...identity,metersPerUnit:2}}),409);
      item = (await result<Data<VpsMapRecord>>(change(sent.id,{calibration:moved,expectedCalibration:identity,name:"Office, by phone"}),200)).data;
      assert.deepEqual([item.calibration,item.name],[moved,"Office, by phone"]);
      await result(change(sent.id,{calibration:identity,expectedCalibration:identity}),409);
      const bound = (await result<Data<SceneDetailDto>>(save((await getScene(scene)).lock_version,{vpsMapVersionId:sent.id}),200)).data;
      assert.equal((await record(sent.id)).sceneCount,1,"the page can warn that moving the map moves this scene");
      as(null);
      assert.deepEqual((await result<{vps:unknown}>(qr({supports_vps:true}),200)).vps,{versionId:sent.id,calibration:moved});
      as(owner);
      await result(change(sent.id,{calibration:{...moved,metersPerUnit:1.1},expectedCalibration:moved}),200);
      as(null);
      assert.deepEqual((await result<{vps:{calibration:{metersPerUnit:number}}}>(qr({supports_vps:true}),200)).vps.calibration.metersPerUnit,1.1);
      as(owner);
      assert.equal((await getScene(scene)).lock_version,bound.lock_version,"moving the map is not an edit of the scene");
      console.log("PASS map adjustment with conflict detection reaches bound scenes and the phone's calibration");

      // A map built on someone's own computer arrives as its two finished files and is checked where it was stored.
      const files = (extra = {}) => maps.POST(jsonRequest(path(team),"POST",{kind:"files",name:"Office, built locally",indexSize:sampleIndex().length,pointsSize:samplePoints(4).length,...extra}),context(team));
      as(f.users.viewer); await result(files(),403);
      as(owner);
      for (const bad of [{indexSize:0},{indexSize:1_500_000_001},{pointsSize:60_001_025},{calibration},{fileName:"index.bin"}]) await result(files(bad),400);
      await result(files({indexSize:1_500_000_000}),201);
      type Upload = {uploadUrl:string;uploadHeaders:Record<string,string>};
      const local = (await result<Data<{id:string;index:Upload;points:Upload}>>(files(),201)).data;
      const folder = signed(local.index.uploadUrl,"index.bin").pathname.slice(1).replace("/index.bin","");
      assert.equal(signed(local.points.uploadUrl,"points.ply").pathname,"/"+folder+"/points.ply");
      for (const sentFile of [local.index,local.points])
        assert.deepEqual(sentFile.uploadHeaders,{"Content-Type":"application/octet-stream","x-oss-forbid-overwrite":"true"},"a stored file can never be replaced");
      item = (await library()).find(map => map.id === local.id)!;
      assert.deepEqual([item.state,item.source,item.sourceBytes,item.build,item.calibration],["uploading","files",sampleIndex().length+samplePoints(4).length,null,identity]);
      assert.equal((await result<Data<VpsMapSummary[]>>(list(team),200)).data.some(map => map.id === local.id),false);
      const finish = (id: string, org = team) => prepare(org,id);
      assert.match((await result<{error:string}>(finish(local.id),400)).error,/还没有上传完成/);
      await result(start(local.id),400);
      stored.set(folder+"/index.bin",sampleIndex(({arrays,view}) => view.setUint32(arrays.points.offset,5,true)));
      stored.set(folder+"/points.ply",samplePoints(4));
      assert.match((await result<{error:string}>(finish(local.id),400)).error,/^index\.bin/,"an index that points outside the map never reaches phones");
      stored.set(folder+"/index.bin",sampleIndex());
      stored.set(folder+"/points.ply",samplePoints(4,(view,at) => view.setFloat32(at,NaN,true)));
      assert.match((await result<{error:string}>(finish(local.id),400)).error,/^points\.ply/);
      assert.equal((await record(local.id)).state,"uploading");
      assert.equal(stored.has(folder+"/points.json"),false);
      stored.set(folder+"/points.ply",samplePoints(4));
      as(f.users.viewer); await result(finish(local.id),403);
      as(f.users.foreign); await result(finish(local.id,foreign),404);
      as(owner);
      const done = (await result<Data<VpsMapSummary>>(finish(local.id),200)).data;
      assert.deepEqual([done.id,done.pointCount,done.calibration],[local.id,5,identity]);
      assert.deepEqual(JSON.parse(Buffer.from(stored.get(folder+"/points.json") as Uint8Array).toString()),{format:"binary-ply-rgb-v1",pointCount:4});
      item = await record(local.id);
      assert.deepEqual([item.state,item.source,item.pointCount,item.imageCount,item.previewUrl,item.build],["ready","files",5,3,null,null]);
      assert.equal(put.mock.callCount(),1);
      await result(finish(local.id),200);
      assert.equal(put.mock.callCount(),1,"a finished map is not checked again");
      signed((await result<Data<{denseUrl:string}>>(previewUrl(team,local.id),200)).data.denseUrl,"points.ply");
      assert.ok((await result<Data<VpsMapSummary[]>>(list(team),200)).data.some(map => map.id === local.id),"scenes can choose it like any other map");
      await result(finish(sent.id),200);
      const unbuilt = (await result<Data<{id:string}>>(video(),201)).data;
      assert.match((await result<{error:string}>(finish(unbuilt.id),400)).error,/建图服务/,"a video becomes a map only through the build");
      console.log("PASS finished map files are checked in storage before they become a map");

      const size = 20_000_000_000;
      const init = mock.method(OSS.prototype,"initMultipartUpload",async () => ({uploadId:"server-upload-123"}));
      const complete = mock.method(OSS.prototype,"completeMultipartUpload",async (key:string, uploadId:string, parts:{number:number;etag:string}[], options:{headers:Record<string,string>}) => {
        assert.equal(uploadId,"server-upload-123");
        assert.equal(options.headers["x-oss-forbid-overwrite"],"true");
        assert.equal(parts.length,299);
        assert.deepEqual(parts.at(-1),{number:299,etag:"a".repeat(32)});
        stored.set(key,size);
        return {};
      });
      try {
        const big = (await result<Data<{id:string;partBytes:number;parts:string[]}>>(video({size}),201)).data;
        assert.equal((await record(big.id)).sourceBytes,size);
        assert.equal(big.partBytes,64*1024**2);
        assert.equal(big.parts.length,299);
        for (const [i,part] of big.parts.entries()) {
          const url = signed(part,"source.360");
          assert.equal(url.searchParams.get("partNumber"),String(i+1));
          assert.equal(url.searchParams.get("uploadId"),"server-upload-123");
          assert.ok(url.searchParams.get("x-oss-additional-headers")?.includes("content-length"));
        }
        const finishVideo = (etags:string[]) => build.POST(jsonRequest(path(team)+"/"+big.id+"/build","POST",{etags}),versionContext(team,big.id));
        const tags = big.parts.map(()=>"a".repeat(32));
        await result(finishVideo(tags.slice(1)),400);
        await result(finishVideo([...tags.slice(1),"<invalid>"]),400);
        as(f.users.viewer); await result(finishVideo(tags),403); as(owner);
        assert.equal(complete.mock.callCount(),0);
        await result(finishVideo(tags),200);
        await result(start(big.id),200);
        assert.equal(complete.mock.callCount(),1);
        assert.equal(builds.at(-1)?.source.bytes,size);
        console.log("PASS 20 GB video: signed parts, strict receipts, checked size and one build");
      } finally { init.mock.restore(); complete.mock.restore(); }
    } finally { head.mock.restore(); get.mock.restore(); put.mock.restore(); }
  } finally {
    acl.mock.restore();
    try { await cleanupServicesFixture(client,f); }
    finally { await Promise.all([client.end(),db.destroy()]); }
  }
}
main().catch(error => { console.error(error); process.exitCode=1; });
