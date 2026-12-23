/** Generic activity code looks kinds up in a table. These files must not name a kind. */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { ACTIVITY_TYPES, activityKind, activityKinds, typesHiddenFrom } from "../lib/activities/kinds";

const root = new URL("../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), "utf8");
const GENERIC = [
  "lib/activities/input.ts", "lib/activities/runtime.server.ts", "lib/activities/service.server.ts", "lib/activities/public.server.ts",
  "lib/activities/geometry.server.ts", "lib/content-model/duplicate.server.ts", "app/api/miniapp/activities/route.ts",
  "app/manage/components/activities/ActivityEditor.tsx", "app/manage/components/activities/ActivityDetailRoute.tsx",
  "app/manage/components/activities/ActivityCard.tsx", "app/manage/components/activities/ActivityCreateDialog.tsx",
  "app/manage/lib/placement-to-viewer.ts",
];

test("generic activity files name no kind of activity", () => {
  const offenders = GENERIC.flatMap(file => read(file).split("\n").flatMap((line, index) =>
    /shop_checkin|forest|danmaku|checkin/i.test(line) ? [`${file}:${index + 1}: ${line.trim().slice(0, 100)}`] : []));
  assert.deepEqual(offenders, []);
});

test("every kind has its rules, its server rules and its editor", () => {
  const types = [...ACTIVITY_TYPES].sort();
  assert.deepEqual(activityKinds().map(kind => kind.type).sort(), types);
  for (const [directory, list] of [["lib/activities/kinds/", "server.ts"], ["app/manage/components/activities/kinds/", "index.ts"]] as const) {
    const files = readdirSync(new URL(directory, root));
    const registry = read(directory + list);
    for (const type of types) {
      // shop_checkin lives in shop-checkin.ts, shop-checkin.server.ts and shop-checkin.tsx.
      const name = type.replaceAll("_", "-");
      const file = files.find(entry => entry === `${name}.server.ts` || entry === `${name}.tsx`);
      assert.ok(file, `${directory} has a file for ${type}`);
      assert.ok(registry.includes(`"./${file!.replace(/\.tsx?$/, "")}"`), `${directory}${list} lists ${file}`);
    }
  }
});

test("a kind is hidden from clients that did not send its flag", () => {
  const flagged = activityKinds().filter(kind => kind.clientFlag);
  assert.ok(flagged.length > 0);
  assert.deepEqual(typesHiddenFrom([]), flagged.map(kind => kind.type));
  assert.deepEqual(typesHiddenFrom(flagged.map(kind => kind.clientFlag!)), []);
  assert.deepEqual(typesHiddenFrom(["workspace_id", "unrelated"]), flagged.map(kind => kind.type));
});

test("a kind without points says why it refuses them", () => {
  for (const kind of activityKinds()) assert.ok(kind.points || kind.noPoints, kind.type);
  assert.throws(() => activityKind("unknown" as never), /Unknown activity type/);
});
