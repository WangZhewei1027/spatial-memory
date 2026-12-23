/**
 * The AR view shared by every player. Its behaviour is tested in the mini program repository,
 * which runs these very files. Here: the package stays loadable outside WeChat, reaches
 * a platform only through `#host/…`, and its README lists exactly the host modules it uses.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import * as THREE from "three";

const root = new URL("../packages/ar-features/", import.meta.url);
const files = (directory = ""): string[] => readdirSync(new URL(directory, root), { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? files(`${directory}${entry.name}/`) : entry.name.endsWith(".js") ? [`${directory}${entry.name}`] : []);
const sources = new Map(files().map(file => [file, readFileSync(new URL(file, root), "utf8")]));
const hostModules = () => new Set([...sources.values()].flatMap(text => [...text.matchAll(/require\(["']#host\/([^"']+)["']\)/g)].map(match => match[1])));

test("every dependency is a file of the package or a host module", () => {
  assert.ok(sources.size >= 40);
  for (const [file, text] of sources) {
    for (const [, specifier] of text.matchAll(/require\(["']([^"']+)["']\)/g)) {
      if (specifier.startsWith("#host/")) continue;
      assert.ok(specifier.startsWith("."), `${file} requires ${specifier}`);
      const target = new URL(specifier.endsWith(".js") ? specifier : `${specifier}.js`, new URL(file, root));
      assert.ok(target.href.startsWith(root.href), `${file} leaves the package with ${specifier}`);
      assert.doesNotThrow(() => readFileSync(target), `${file} requires a missing file ${specifier}`);
    }
    assert.doesNotMatch(text, /^\s*(import|export)\s/m, `${file} is CommonJS: it is copied into the mini program as it is`);
  }
});

test("the README lists exactly the host modules the code uses", () => {
  const readme = readFileSync(new URL("README.md", root), "utf8");
  const table = readme.slice(readme.indexOf("## 宿主模块"), readme.indexOf("## 修改之后"));
  const listed = new Set<string>();
  for (const [, cell] of table.matchAll(/^\| (`[^|]+) \|/gm)) {
    for (const [, name] of cell.matchAll(/`([^`]+)`/g)) {
      const group = name.match(/^(.*)\{([^}]+)\}$/);
      if (group) for (const part of group[2].split(",")) listed.add(group[1] + part);
      else if (!name.startsWith("#")) listed.add(name);
    }
  }
  assert.deepEqual([...listed].sort(), [...hostModules()].sort());
});

test("the whole view loads with a host that is not WeChat", () => {
  // Any export a file takes from a host module at load time exists as a function or a class.
  const anything: unknown = new Proxy(function () {}, { get: (_target, key) => key === "THREE" ? THREE : key === "prototype" ? {} : anything, apply: () => anything, construct: () => ({}) });
  const loader = Module as unknown as { _resolveFilename(request: string, ...rest: unknown[]): string; _load(request: string, ...rest: unknown[]): unknown };
  const resolve = loader._resolveFilename, load = loader._load;
  const seen = new Set<string>();
  loader._load = function (request, ...rest) {
    if (!request.startsWith("#host/")) return load.call(this, request, ...rest);
    seen.add(request.slice(6));
    if (request === "#host/three") return { THREE };
    // The model's shape is checked when its specification loads.
    if (request === "#host/image-matcher-build") return { input: [1, 224, 224, 3], output: 1024, modelBytes: 1, wasmPath: "inference.wasm", modelPaths: ["model.bin"] };
    return anything;
  };
  loader._resolveFilename = function (request, ...rest) { return request.startsWith("#host/") ? request : resolve.call(this, request, ...rest); };
  try {
    const require = createRequire(import.meta.url);
    const core = require(fileURLToPath(new URL("view/core.js", root)));
    assert.deepEqual(Object.keys(core).sort(), ["buildInitialState", "initialData", "lifecycle", "methods"]);
    assert.deepEqual(Object.keys(core.lifecycle), ["attached", "ready", "detached", "hide", "show", "resize"]);
    for (const name of ["tapAt", "startAR", "handleTick", "recognizeAnchor", "fetchNearbyAssets", "loadMapConfig", "dispatchActivity"]) {
      assert.equal(typeof core.methods[name], "function", `the view has ${name}`);
    }
    assert.equal(core.methods.onCanvasTap, undefined, "reading touch coordinates is the host's part");
    for (const file of sources.keys()) require(fileURLToPath(new URL(file, root)));
    assert.ok(seen.has("backend") && seen.has("resources"));
  } finally {
    loader._load = load;
    loader._resolveFilename = resolve;
  }
});
