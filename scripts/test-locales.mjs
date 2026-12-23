/** Every key the interface asks for exists in both languages. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SERVER_MESSAGES_EN, translateServerMessage } from "../lib/errors/server-messages.en.ts";
import { serverMessages } from "./test-support/server-messages.mjs";

const root = new URL("../", import.meta.url);
const flatten = (value, prefix = "") => Object.entries(value).flatMap(([key, child]) =>
  child && typeof child === "object" ? flatten(child, `${prefix}${key}.`) : [`${prefix}${key}`]);
const base = (key) => key.replace(/_(zero|one|two|few|many|other)$/, "");
const locales = Object.fromEntries(["zh", "en"].map((language) =>
  [language, new Set(flatten(JSON.parse(readFileSync(new URL(`locales/${language}.json`, root), "utf8"))).map(base))]));
const sources = ["app", "components", "hooks", "lib"].flatMap((directory) =>
  readdirSync(new URL(`${directory}/`, root), { recursive: true })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => `${directory}/${name}`));

test("both languages define the same keys", () => {
  assert.deepEqual([...locales.zh].filter((key) => !locales.en.has(key)), []);
  assert.deepEqual([...locales.en].filter((key) => !locales.zh.has(key)), []);
});

test("keys used without an inline default exist, including ones built from variables", () => {
  const missing = [];
  for (const file of sources) {
    const source = readFileSync(new URL(file, root), "utf8");
    // t("a.b") and t("a.b", { … }); a second string argument is a default.
    for (const [, key] of source.matchAll(/\bt\(\s*["']([\w.]+)["']\s*(?:\)|,\s*\{(?![^}]*defaultValue))/g))
      // contentModel.integration.* ships its zh/en pairs next to the code (integration-text.ts).
      if (!locales.zh.has(key) && !key.startsWith("contentModel.integration.")) missing.push(`${file}: ${key}`);
    for (const [, template] of source.matchAll(/\bt\(\s*`([^`]*\$\{[^`]*)`\s*(?:\)|,\s*\{(?![^}]*defaultValue))/g)) {
      const parts = template.split(/\$\{[^{}]*\}/);
      if (parts.some((part) => /[^\w.]/.test(part))) continue;
      const pattern = new RegExp(`^${parts.map((part) => part.replaceAll(".", "\\.")).join("[\\w.-]+")}$`);
      if (![...locales.zh].some((key) => pattern.test(key))) missing.push(`${file}: ${template}`);
    }
  }
  assert.deepEqual(missing, []);
});

/** Email, SMS and stored names: written for a person, never shown as an API error. */
const NOT_AN_ERROR = new Set(["确认邮箱 / Confirm your email", "点击以下链接完成邮箱确认：\n{0}", "速通互联验证码", "记忆树", "{0} 副本"]);

test("every message the server can send to the Web app has an English version", () => {
  const messages = serverMessages(fileURLToPath(root));
  assert.ok(messages.size > 250, "the extractor still finds the server's messages");
  const missing = [...messages].filter(([message]) => !SERVER_MESSAGES_EN[message] && !NOT_AN_ERROR.has(message)).map(([message, files]) => `${files[0]}: ${message}`);
  assert.deepEqual(missing, []);
  assert.deepEqual(Object.keys(SERVER_MESSAGES_EN).filter((message) => !messages.has(message)), [], "translations of messages that no longer exist");
  for (const [source, english] of Object.entries(SERVER_MESSAGES_EN)) assert.doesNotMatch(english, /[\u4e00-\u9fff]/, source);
});

test("interpolated and nested server messages translate as a whole", () => {
  assert.equal(translateServerMessage("名称不能为空"), "Enter a name");
  assert.equal(translateServerMessage("请求包含未知字段: points"), "The request contains unknown fields: points");
  assert.equal(translateServerMessage("场景已被其他人更新，请保留本地内容并重新载入"), "Scene was changed by someone else. Keep your local changes and reload");
  assert.equal(translateServerMessage("name 不能超过 200 个字符"), "name can be up to 200 characters");
  assert.equal(translateServerMessage("limit 必须是 1–100 之间的整数"), "limit must be a whole number between 1 and 100");
  assert.equal(translateServerMessage("workspaceId 必须是 UUID"), "workspaceId must be a UUID");
  assert.equal(translateServerMessage("没有登记过的消息"), "没有登记过的消息");
});
