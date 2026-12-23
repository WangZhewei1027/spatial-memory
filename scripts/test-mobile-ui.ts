import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createElement as h, type FunctionComponent, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformSync } from "esbuild";
import * as mobileUi from "../packages/mobile-ui/runtime.js";

// The package is plain JavaScript; the checker's guesses about it are narrower than what it accepts.
/* eslint-disable @typescript-eslint/no-explicit-any */
const createRuntime = mobileUi.createRuntime as unknown as (options: Record<string, unknown>) => any;
const El = mobileUi.El as unknown as FunctionComponent<Record<string, unknown>>;
const Use = mobileUi.Use as unknown as FunctionComponent<Record<string, unknown>>;
/* eslint-enable @typescript-eslint/no-explicit-any */

const root = path.resolve(__dirname, "../packages/mobile-ui");
const list = (folder: string, extension: string) => (fs.readdirSync(path.join(root, folder), { recursive: true }) as string[])
  .filter(file => file.endsWith(extension)).map(file => file.slice(0, -extension.length)).sort();
const views = list("views", ".jsx");

type Definition = Record<string, unknown>;
function runtimeWith(definitions: Record<string, Definition>, viewsByName: Record<string, unknown>) {
  const errors: unknown[] = [];
  const runtime = createRuntime({ views: viewsByName, builtIns: {}, units: (style: string) => style, describeElement: () => ({}),
    reportError: (error: unknown) => errors.push(error), app: {} });
  const scope: Record<string, unknown> = {};
  for (const [name, definition] of Object.entries(definitions)) {
    runtime.define(name, () => (scope[name.startsWith("pages/") ? "Page" : "Component"] as (d: Definition) => void)(definition), scope);
  }
  return { runtime, errors };
}

test("every view compiles, is listed, and only uses components that have a view", () => {
  const index = fs.readFileSync(path.join(root, "views/index.js"), "utf8");
  for (const name of views) {
    const source = fs.readFileSync(path.join(root, "views", `${name}.jsx`), "utf8");
    transformSync(source, { loader: "jsx", jsx: "automatic" });
    assert.ok(index.includes(`"${name}":`), `views/index.js does not list ${name}`);
    for (const [, used] of source.matchAll(/<Use path="([^"]+)"/g)) assert.ok(views.includes(used), `${name} uses ${used}, which has no view`);
  }
  assert.equal((index.match(/^import /gm) || []).length, views.length);
});

test("every style belongs to a view and writes lengths in page units", () => {
  for (const name of list("styles", ".css")) {
    if (name !== "app") assert.ok(views.includes(name), `${name}.css has no view`);
    const css = fs.readFileSync(path.join(root, "styles", `${name}.css`), "utf8");
    assert.ok(!/\d(rpx|vw|vh)\b/.test(css), `${name}.css uses a unit measured against the window`);
  }
});

test("setData writes paths without changing the objects a view already holds", () => {
  const { runtime } = runtimeWith({ "pages/a/a": { data: { list: [{ title: "one" }], view: { open: false } } } }, {});
  const page = runtime.instantiate("pages/a/a", "page");
  const before = page.data.list;
  page.setData({ "list[0].title": "two", "view.open": true, "added.deep[1]": 5 });
  assert.deepEqual(JSON.parse(JSON.stringify(page.data)), { list: [{ title: "two" }], view: { open: true }, added: { deep: [null, 5] } });
  assert.notEqual(page.data.list, before);
  assert.equal(before[0].title, "one");
  const again = runtime.instantiate("pages/a/a", "page");
  assert.equal(again.data.list[0].title, "one", "instances do not share data");
});

test("a component receives properties, runs its observers and sends events to its owner", () => {
  const seen: Array<unknown> = [];
  const { runtime, errors } = runtimeWith({
    "components/counter/index": {
      properties: { count: { type: Number, value: 1, observer(next: number, previous: number) { seen.push(["count", next, previous]); } }, label: String },
      data: { double: 0 },
      observers: { "count, label"(this: { setData(patch: object): void }, count: number, label: string) { seen.push(["both", count, label]); this.setData({ double: count * 2 }); } },
      methods: { bump(this: { triggerEvent(type: string, detail: object): void; data: { count: number } }) { this.triggerEvent("countChange", { next: this.data.count + 1 }); } },
    },
  }, {});
  const component = runtime.instantiate("components/counter/index", "component");
  assert.deepEqual([component.data.count, component.data.label, component.data.double], [1, "", 0]);
  component.__receive({ count: 3, label: "x", id: "c", dataset: { key: "k" } });
  assert.deepEqual([...seen], [["count", 3, 1], ["both", 3, "x"]]);
  assert.equal(component.data.double, 6);
  component.__events = { countchange: (event: unknown) => { seen.push(event); } };
  component.bump();
  const event = seen[seen.length - 1] as { type: string; detail: unknown; currentTarget: { id: string; dataset: unknown } };
  assert.deepEqual([event.type, event.detail, event.currentTarget.id, event.currentTarget.dataset], ["countChange", { next: 4 }, "c", { key: "k" }]);
  assert.deepEqual(errors, []);
});

test("a page draws its components, their slots and their prefixed class names", () => {
  type ViewProps = { d: Record<string, unknown>; bind(name: string): unknown; cx(names: string): string; self: unknown; slots: Record<string, ReactNode>; children: ReactNode };
  const { runtime, errors } = runtimeWith({
    "pages/a/a": { data: { title: "Hello", items: ["x", "y"] } },
    "components/shell/index": { properties: { tone: String }, data: {} },
  }, {
    "pages/a/a": ({ d, cx, self }: ViewProps) => h(Use, { path: "components/shell/index", owner: self, tone: "dark", className: cx("frame"),
      slots: { top: h(El, { tag: "text", className: cx("title") }, d.title as string) } },
      (d.items as string[]).map(item => h(El, { key: item, tag: "view", className: cx("row") }, item))),
    "components/shell/index": ({ d, cx, slots, children }: ViewProps) => h(El, { tag: "view", className: cx(`shell ${d.tone}`) }, slots.top, children),
  });
  const html = renderToStaticMarkup(runtime.createPage("pages/a/a").element());
  assert.equal(html, '<wx-shell wx-host="shell" class="frame"><wx-view class="shell--shell shell--dark">'
    + '<wx-text class="title">Hello</wx-text><wx-view class="row">x</wx-view><wx-view class="row">y</wx-view></wx-view></wx-shell>');
  assert.deepEqual(errors, []);
});

test("a script that registers nothing is refused", () => {
  const { runtime } = runtimeWith({}, {});
  assert.throws(() => runtime.define("pages/b/b", () => {}, {}), /pages\/b\/b/);
  assert.throws(() => runtime.instantiate("pages/c/c", "page"), /pages\/c\/c/);
});
