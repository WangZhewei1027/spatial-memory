import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { ContentError } from "@/lib/content-model/errors";
import { validateModel } from "./model-validation.server";

const ORIGIN = "https://model-thumbnail.invalid";
const RENDER_TIMEOUT_MS = 90_000;
let active = false;

// An exact allowlist, never a filesystem path derived from the uploaded model.
const MODULES = [
  "build/three.module.js", "build/three.core.js",
  "examples/jsm/loaders/GLTFLoader.js", "examples/jsm/loaders/DRACOLoader.js",
  "examples/jsm/utils/BufferGeometryUtils.js", "examples/jsm/utils/SkeletonUtils.js",
  "examples/jsm/environments/RoomEnvironment.js",
  "examples/jsm/libs/meshopt_decoder.module.js",
  "examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js",
  "examples/jsm/libs/draco/gltf/draco_decoder.wasm",
] as const;
const HTML = `<!doctype html><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module" src="/renderer.mjs"></script>`;

/** Render a fixed, lit, animation-free view as a 512 × 512 PNG. Each call owns
 * its browser, including decoder workers and WebGL memory; closing it releases
 * all resources on success, timeout, invalid input, or renderer crash. */
export async function generateModelThumbnail(buffer: Buffer): Promise<Buffer> {
  validateModel(buffer);
  if (active) throw new ContentError("VALIDATION_FAILED", "模型缩略图生成繁忙，请稍后重试", undefined, 429);
  active = true;
  let browser: Browser | undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    const files = new Map<string, Buffer>(await Promise.all(MODULES.map(async (name) => [
      `${ORIGIN}/three/${name}`, await readFile(join(process.cwd(), "node_modules/three", name)),
    ] as const)));
    const renderer = await readFile(join(process.cwd(), "lib/upload/model-thumbnail-renderer.mjs"));
    try {
      browser = await chromium.launch({
        headless: true, timeout: 20_000,
        // Media decoders do not need application database or cloud credentials.
        // The function package keeps its shared libraries and font setup outside the system paths.
        env: Object.fromEntries(["PATH", "HOME", "TMPDIR", "SYSTEMROOT", "LD_LIBRARY_PATH", "FONTCONFIG_PATH"].flatMap((name) => process.env[name] ? [[name, process.env[name]!]] : [])),
        // Playwright already runs the browser without its sandbox. Many Function Compute instances also
        // refuse the one of the graphics process, and WebGL is then missing.
        args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-sandbox", "--disable-dev-shm-usage", "--js-flags=--max-old-space-size=256"],
      });
    } catch {
      throw new ContentError("INTERNAL", "模型缩略图服务暂不可用，请稍后重试", undefined, 503);
    }
    const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 512, height: 512 } });
    // No actual HTTP server or outbound request. Every permitted byte is provided
    // from the trusted module map or this call's upload, including Draco WASM.
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (url === `${ORIGIN}/`) return route.fulfill({
        body: HTML, contentType: "text/html",
        headers: { "Content-Security-Policy": "default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; connect-src 'self' data: blob:; img-src data: blob:; worker-src blob:" },
      });
      if (url === `${ORIGIN}/renderer.mjs`) return route.fulfill({ body: renderer, contentType: "text/javascript" });
      if (url === `${ORIGIN}/model`) return route.fulfill({ body: buffer, contentType: "application/octet-stream" });
      const body = files.get(url);
      if (body) return route.fulfill({ body, contentType: url.endsWith(".wasm") ? "application/wasm" : "text/javascript" });
      return route.abort("blockedbyclient");
    });
    const page = await context.newPage();
    const render = async () => {
      await page.goto(`${ORIGIN}/`, { waitUntil: "load", timeout: RENDER_TIMEOUT_MS });
      await page.waitForFunction(() => "thumbnailResult" in window, undefined, { timeout: RENDER_TIMEOUT_MS });
      const result: unknown = await page.evaluate(() => Reflect.get(window, "thumbnailResult"));
      if (typeof result !== "string" || !result.startsWith("data:image/png;base64,")) throw new Error(String(result).slice(0, 300));
      const output = Buffer.from(result.slice("data:image/png;base64,".length), "base64");
      if (!output.length || output.length > 2 * 1024 * 1024) throw new Error("Invalid render output");
      return output;
    };
    return await Promise.race([
      render(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ContentError("VALIDATION_FAILED", "模型缩略图生成超时，请简化模型后重试")), RENDER_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    if (error instanceof ContentError) throw error;
    // The message is for users. The cause tells operators why, for example in the worker's log.
    throw Object.assign(new ContentError("VALIDATION_FAILED", "模型无法生成缩略图，请检查模型、纹理及压缩格式"), { cause: error });
  } finally {
    if (timer) clearTimeout(timer);
    await browser?.close().catch(() => {});
    active = false;
  }
}
