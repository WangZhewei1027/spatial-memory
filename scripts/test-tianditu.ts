import assert from "node:assert/strict";
import test from "node:test";
import { parsePlaces, searchPlaces } from "../components/map/tianditu";

test("Tianditu preserves coordinates and disambiguates names by address", () => {
  const pois = [
    { name: "人民公园", address: "上海市黄浦区", lonlat: "121.47123456, 31.23" },
    { name: "人民公园", address: "成都市青羊区", lonlat: "104.06 30.66" },
    { name: "invalid", lonlat: "121," },
    { name: "invalid", lonlat: "31,121" },
    { name: "invalid", lonlat: "181,0" },
  ];
  assert.deepEqual(parsePlaces({ status: { infocode: "1000" }, pois }), [
    { name: "人民公园", address: "上海市黄浦区", longitude: 121.47123456, latitude: 31.23, offset: 600 },
    { name: "人民公园", address: "成都市青羊区", longitude: 104.06, latitude: 30.66, offset: 600 },
  ]);
});

test("Tianditu fits administrative areas and distinguishes empty results from errors", () => {
  const [area] = parsePlaces({ area: { name: "示例区", bound: "120,30,121,31" } });
  assert.equal(area.longitude, 120.5);
  assert.equal(area.latitude, 30.5);
  assert.ok(area.offset > 1000);
  assert.deepEqual(parsePlaces({ status: { infocode: 1000 }, count: "0" }), []);
  assert.throws(() => parsePlaces({ status: { infocode: "1001" } }));
  assert.throws(() => parsePlaces({ code: 403, msg: "invalid key" }));
});

test("Tianditu encodes the keyword and passes the cancellation signal to the browser", async (t) => {
  const { signal } = new AbortController();
  const query = "上海 + A&B";
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.origin + url.pathname, "https://api.tianditu.gov.cn/v2/search");
    assert.equal(url.searchParams.get("tk"), "fixture");
    assert.equal(url.searchParams.get("type"), "query");
    assert.equal(JSON.parse(url.searchParams.get("postStr")!).keyWord, query);
    assert.equal(init.signal, signal);
    assert.equal(init.credentials, "omit");
    return new Response(null, { status: 403 });
  });
  await assert.rejects(searchPlaces("  " + query, "fixture", signal), /unavailable/);
});
