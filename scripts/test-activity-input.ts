import assert from "node:assert/strict";
import { test } from "node:test";
import { parseForestOffset } from "../lib/activities/forest-input";
import { distanceMeters, effectiveConfig, parseActivityArea, parseActivityConfig, parseLocation, parsePoints } from "../lib/activities/input";

test("activity configuration is type-specific and bounded", () => {
  assert.deepEqual(effectiveConfig("shop_checkin", { checkinRadiusMeters: 60 }), { checkinRadiusMeters: 60 });
  assert.deepEqual(effectiveConfig("shop_checkin", {}), { checkinRadiusMeters: 50 });
  assert.deepEqual(effectiveConfig("danmaku", { maxLength: 200 }), { maxLength: 200 });
  assert.deepEqual(effectiveConfig("danmaku", {}), { maxLength: 50 });
  assert.deepEqual(effectiveConfig("danmaku", null), { maxLength: 50 });
  assert.deepEqual(effectiveConfig("danmaku", { maxLength: 500 }), { maxLength: 500 });
  for (const value of [0, 501, 1.5, "20", Number.NaN]) assert.throws(() => parseActivityConfig({ maxLength: value }, "danmaku"));
  assert.throws(() => parseActivityConfig({ maxLength: 200 }, "shop_checkin"));
  assert.throws(() => parseActivityConfig({ unknown: true }, "danmaku"));
});
test("location and point parsers reject partial, duplicate and malformed input", () => {
  assert.equal(parseLocation(null), null);
  assert.throws(() => parseLocation({ longitude: 121 }));
  assert.throws(() => parseLocation({ longitude: 181, latitude: 20 }));
  assert.throws(() => parsePoints([{ name: "point", imageAssetId: "arbitrary" }], "shop_checkin"));
  const id = "11111111-1111-4111-8111-111111111111";
  assert.throws(() => parsePoints([{ id, name: "one" }, { id, name: "two" }], "shop_checkin"));
  assert.throws(() => parsePoints([{ id, name: "point", enabled: false }], "shop_checkin"));
  assert.throws(() => parsePoints([{ id, name: "point", location: { longitude: 121 } }], "shop_checkin"));
  assert.deepEqual(parsePoints([{ name: "Point" }], "shop_checkin")[0], { name: "Point", description: null, ordinal: 0, imageAssetId: null, rewardAssetId: null, state: "active" });
  assert.equal(parsePoints([{ name: "Point", location: null }], "shop_checkin")[0].location, null);
  const location = { longitude: 121.5, latitude: 31.2 };
  assert.deepEqual(parsePoints([{ name: "Point", location }], "shop_checkin")[0].location, location);
});
test("activity area keeps omitted coordinates and validates a complete shared scope", () => {
  const location = { longitude: 121.5, latitude: 31.2 };
  const prior = { location, radius_meters: 100 };
  assert.deepEqual(parseActivityArea({}), { location: null, radius_meters: null });
  assert.deepEqual(parseActivityArea({}, prior), prior);
  assert.deepEqual(parseActivityArea({ radiusMeters: 200 }, prior), { location, radius_meters: 200 });
  assert.deepEqual(parseActivityArea({ location: null, radiusMeters: null }, prior), { location: null, radius_meters: null });
  for (const body of [{ location }, { radiusMeters: 100 }, { location, radiusMeters: 0 }, { location, radiusMeters: 100001 }, { location, radiusMeters: "100" }]) {
    assert.throws(() => parseActivityArea(body));
  }
  assert.throws(() => parseActivityArea({ location: null }, prior));
});
test("check-in distance handles exact positions and the date line", () => {
  assert.equal(distanceMeters({ latitude: 31, longitude: 121 }, { latitude: 31, longitude: 121 }), 0);
  const distance = distanceMeters({ latitude: 0, longitude: 179.9999 }, { latitude: 0, longitude: -179.9999 });
  assert.ok(distance > 20 && distance < 25);
  assert.ok(distanceMeters({ latitude: 31.2, longitude: 121.5 }, { latitude: 31.201, longitude: 121.5 }) > 50);
});

test("forest horizontal plane offset accepts only finite meter components, with no raw pose", () => {
  assert.equal(parseForestOffset(undefined), null);
  const offset = { east: 1.5, north: -2 };
  assert.deepEqual(parseForestOffset(offset), offset);
  for (const invalid of [null, { east: 0 }, { ...offset, north: NaN }, { ...offset, east: Infinity },
    { ...offset, east: "1" }, { ...offset, north: 101 }, { ...offset, matrix: [1] }]) {
    assert.throws(() => parseForestOffset(invalid));
  }
});

test("forest reads discard retired fields and writes accept only current rules", () => {
  const defaults = { maxLength: 280, plantRadiusMeters: 30, maxAccuracyMeters: 15, wiltDays: 7 };
  assert.deepEqual(effectiveConfig("forest", {}), defaults);
  const current = { ...defaults, maxLength: 60, wiltDays: 14 };
  const stored = { ...current, initialSeeds: 0, repliesPerSeed: 5 };
  assert.deepEqual(effectiveConfig("forest", stored), current);
  assert.deepEqual(parseActivityConfig(current, "forest"), current);
  assert.throws(() => parseActivityConfig({ initialSeeds: 0 }, "forest"));
  assert.throws(() => parseActivityConfig({ repliesPerSeed: 5 }, "forest"));
  assert.throws(() => effectiveConfig("forest", { ...stored, unknown: true }));
});

test("forest settings, legacy ceremony windows and site definitions are type-specific", () => {
  const start = "2027-02-01T11:30:00+08:00", end = "2027-02-02T11:30:00+08:00";
  assert.equal(parseActivityConfig({ ceremonyStart: start, ceremonyEnd: end }, "forest").ceremonyStart, "2027-02-01T03:30:00.000Z");
  for (const input of [{ ceremonyStart: start }, { ceremonyEnd: start, ceremonyStart: end }, { plantRadiusMeters: 300 },
    { wiltDays: 0 }, { maxAccuracyMeters: 0 }, { checkinRadiusMeters: 5 }]) {
    assert.throws(() => parseActivityConfig(input, "forest"));
  }
  const point = { name: "树下", location: { latitude: 31, longitude: 121 }, forest: { zone: "plant" } };
  assert.equal(parsePoints([point], "forest")[0].forest?.capacity, 5);
  assert.throws(() => parsePoints([point], "shop_checkin"));
  assert.throws(() => parsePoints([{ ...point, location: null }], "forest"));
  for (const forest of [{}, { zone: "unsafe" }, { zone: "plant", capacity: 51 }, { zone: "forbid", radiusMeters: 0 },
    { zone: "observe", starter: { title: "记忆", species: "memory" } }, { zone: "plant", starter: { title: "提问", species: "question" } }]) {
    assert.throws(() => parsePoints([{ ...point, forest }], "forest"));
  }
});
