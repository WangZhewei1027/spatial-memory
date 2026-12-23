/** Links on public pages must open something: repository documents and guide sections move. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const navigation = readFileSync("app/components/PublicNavigation.tsx", "utf8");

test("navigation links to documents that exist in this repository", () => {
  const paths = [...navigation.matchAll(/\$\{PROJECT_DOCS\}(\/[^`]+)`/g)].map((match) => `docs${match[1]}`);
  assert.ok(paths.length >= 2);
  for (const path of paths) assert.ok(existsSync(path), `${path} is missing`);
});

test("guide links point at sections that exist in both languages", () => {
  const sections = [...navigation.matchAll(/"\/instructions#([^"]+)"/g)].map((match) => match[1]);
  assert.ok(sections.length >= 3);
  for (const language of ["zh", "en"]) {
    const guide = readFileSync(`app/instructions/${language}.mdx`, "utf8");
    for (const id of sections) assert.ok(guide.includes(`id="${id}"`), `#${id} is missing from ${language}.mdx`);
  }
});
