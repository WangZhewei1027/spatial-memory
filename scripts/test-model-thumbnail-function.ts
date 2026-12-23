import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createThumbnailServer } from "../deploy/model-thumbnail/server";
import { ContentError } from "../lib/content-model/errors";
import { createModelThumbnail } from "../lib/upload/model-thumbnail-remote.server";
import { generateModelThumbnail } from "../lib/upload/model-thumbnail.server";
import { modelGlb, modelGltf } from "./test-support/model-thumbnail-fixtures";

const TOKEN = "test-thumbnail-token-".repeat(2);

async function serve(t: TestContext, render?: (model: Buffer) => Promise<Buffer>) {
  const server = createThumbnailServer(TOKEN, render).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((done) => { server.close(done); server.closeAllConnections(); }));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function configure(t: TestContext, url: string, token: string) {
  Object.assign(process.env, { MODEL_THUMBNAIL_URL: url, MODEL_THUMBNAIL_TOKEN: token });
  t.after(() => { delete process.env.MODEL_THUMBNAIL_URL; delete process.env.MODEL_THUMBNAIL_TOKEN; });
  return t.mock.method(console, "warn", () => {});
}

const failsWith = (code: string) => (error: unknown) => error instanceof ContentError && error.code === code;

test("the function draws the same cover as the container", async (t) => {
  const local = await createModelThumbnail(modelGlb());
  let calls = 0;
  configure(t, await serve(t, (model) => { calls++; return generateModelThumbnail(model); }), TOKEN);
  assert.deepEqual(await createModelThumbnail(modelGlb()), local);
  assert.equal(calls, 1);
});

test("a model that cannot be drawn is reported as invalid, an outage as unavailable", async (t) => {
  const warn = configure(t, await serve(t), TOKEN);
  await assert.rejects(createModelThumbnail(Buffer.from("not a model")), failsWith("VALIDATION_FAILED"));
  const empty = Buffer.from(JSON.stringify({ ...modelGltf(), nodes: [{}] }));
  await assert.rejects(createModelThumbnail(empty), failsWith("VALIDATION_FAILED"));
  assert.match(String(warn.mock.calls.at(-1)?.arguments), /no visible geometry/, "the log says why, the function itself keeps none");
  for (const render of [
    async () => { throw new Error("renderer crashed"); },
    async () => { throw new ContentError("INTERNAL", "no browser", undefined, 503); },
    async () => Buffer.from("not an image"),
  ]) {
    process.env.MODEL_THUMBNAIL_URL = await serve(t, render);
    await assert.rejects(createModelThumbnail(modelGlb()), failsWith("INTERNAL"));
  }
  process.env.MODEL_THUMBNAIL_URL = "http://127.0.0.1:1";
  await assert.rejects(createModelThumbnail(modelGlb()), failsWith("INTERNAL"));
});

test("half a configuration fails instead of drawing on the server", async (t) => {
  configure(t, "", TOKEN);
  await assert.rejects(createModelThumbnail(modelGlb()), failsWith("INTERNAL"));
  configure(t, "http://127.0.0.1:1", "");
  await assert.rejects(createModelThumbnail(modelGlb()), failsWith("INTERNAL"));
});

test("the function refuses callers without the key, unknown paths and oversized models", async (t) => {
  let calls = 0;
  const url = await serve(t, async () => { calls++; return Buffer.alloc(0); });
  const send = (path: string, token: string, body = "x") =>
    fetch(url + path, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body }).then((response) => response.status);
  assert.equal(await send("/render", "wrong"), 401);
  assert.equal(await send("/other", TOKEN), 404);
  assert.equal(await send("/render", TOKEN, "x".repeat(5 * 1024 * 1024 + 1)), 413);
  assert.equal((await fetch(`${url}/render`)).status, 404);
  assert.equal((await fetch(`${url}/health`)).status, 200);
  assert.equal(calls, 0);
  assert.throws(() => createThumbnailServer("short"));
});
