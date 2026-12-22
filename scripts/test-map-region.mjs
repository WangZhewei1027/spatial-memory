import assert from "node:assert/strict";
import { test } from "node:test";
import { isTiandituRegion } from "../public/js/viewer/src/utils/tiandituRegion.js";
import { manageBaseMaps } from "../public/js/viewer/src/managers/baseMapManager.js";

test("map routing distinguishes neighboring countries inside the same bounding box", () => {
  for (const point of [
    [121.5, 31.2], [116.4, 39.9], [87.6, 43.8], [91.12, 29.65],
    [109.51, 18.25], [114.17, 22.31], [113.54, 22.19], [121.56, 25.03],
  ]) assert.equal(isTiandituRegion(...point), true, String(point));

  for (const point of [
    [126.98, 37.56], [105.84, 21.02], [106.91, 47.91], [131.88, 43.12],
    [139.77, 35.68], [-73.99, 40.75], [0, 0], [NaN, 39],
  ]) assert.equal(isTiandituRegion(...point), false, String(point));
});

test("overseas startup, pan, cross-border flights, saved layer choices and stale tile errors", () => {
  const messages = [];
  const signal = () => ({ addEventListener(fn) { this.emit = fn; } });
  const world = { name: "world" };
  const picker = {
    imageryProviderViewModels: [], terrainProviderViewModels: [{}],
    set selectedImagery(model) {
      this.selected = model;
      this.layers = model?.creationFunction?.() ?? [];
    },
    get selectedImagery() { return this.selected; },
  };
  let center = { longitude: 139.76, latitude: 35.68 };
  let boundaryPoint;
  const camera = {
    changed: signal(), moveEnd: signal(),
    pickEllipsoid: ({ x, y }) => boundaryPoint && x === boundaryPoint.x && y === boundaryPoint.y
      ? boundaryPoint.position : center,
  };
  globalThis.window = {
    parent: { postMessage: msg => messages.push(msg) },
    location: { origin: "https://editor.test" },
  };
  globalThis.document = { documentElement: { classList: { toggle() {} } } };
  globalThis.Cesium = {
    Cartesian2: class { constructor(x, y) { this.x = x; this.y = y; } },
    Cartographic: { fromCartesian: point => point },
    Math: { toDegrees: n => n }, Credit: class {},
    createDefaultImageryProviderViewModels: () => [world],
    ProviderViewModel: class { constructor(options) { Object.assign(this, options); } },
    WebMapTileServiceImageryProvider: class {
      constructor({ layer }) { this.layer = layer; this.errorEvent = signal(); }
    },
  };
  try {
    const map = manageBaseMaps({
      baseLayerPicker: { viewModel: picker }, camera, canvas: { clientWidth: 800, clientHeight: 600 },
    }, "fixture");
    camera.moveEnd.emit();
    assert.equal(messages.length, 0, "ignore the startup camera until the host supplies the actual view");
    map.prepareFlight(center.longitude, center.latitude);
    map.setMode("street");
    camera.moveEnd.emit();
    assert.equal(picker.selectedImagery, world);
    const other = { name: "user selected" };
    picker.selectedImagery = other;
    center = { longitude: 121.5, latitude: 31.2 };
    camera.moveEnd.emit();
    assert.deepEqual(picker.layers.map(p => p.layer), ["vec", "cva"]);
    map.setMode("satellite");
    const old = picker.layers[0];
    center = { longitude: 126.98, latitude: 37.56 };
    camera.changed.emit();
    camera.moveEnd.emit();
    old.errorEvent.emit({ error: { statusCode: 403 } });
    assert.equal(picker.selectedImagery, other);
    assert.equal(messages.at(-1).type, "BASE_MAP_REGION");
    map.prepareFlight(116.4, 39.9);
    assert.equal(picker.selectedImagery, other);
    center = { longitude: 116.4, latitude: 39.9 };
    camera.moveEnd.emit();
    assert.deepEqual(picker.layers.map(p => p.layer), ["img", "cia"]);
    assert.deepEqual(messages.map(msg => msg.payload.domestic), [false, true, false, true]);
    // Keep the camera centered in China while another country or the
    // horizon appears at an edge, including during an animated zoom.
    map.prepareFlight(center.longitude, center.latitude);
    boundaryPoint = { x: 800, y: 300, position: { longitude: 126.98, latitude: 37.56 } };
    camera.changed.emit();
    assert.equal(picker.selectedImagery, other);
    assert.deepEqual(messages.at(-1).payload, { domestic: false, mixed: true });
    boundaryPoint = { x: 0, y: 0, position: undefined };
    camera.moveEnd.emit();
    assert.equal(picker.selectedImagery, other, "space in a corner requires global imagery");
    boundaryPoint = undefined;
    camera.moveEnd.emit();
    assert.deepEqual(picker.layers.map(p => p.layer), ["img", "cia"]);

    // An out-of-coverage tile can fail before the first camera change event.
    boundaryPoint = { x: 200, y: 0, position: undefined };
    picker.layers[1].errorEvent.emit({ error: { statusCode: 403 } });
    assert.equal(picker.selectedImagery, other);
    assert.equal(messages.at(-1).type, "BASE_MAP_REGION");
    boundaryPoint = undefined;
    camera.moveEnd.emit();
    picker.layers[0].errorEvent.emit({ error: { statusCode: 403 } });
    assert.equal(messages.at(-1).type, "BASE_MAP_ERROR");
    assert.equal(picker.selectedImagery, other, "a local rejection must never leave a blank globe");
    camera.moveEnd.emit();
    assert.equal(picker.selectedImagery, other, "avoid automatically retrying a rejected layer in place");
    map.setMode("satellite");
    assert.deepEqual(picker.layers.map(p => p.layer), ["img", "cia"]);
  } finally {
    delete globalThis.Cesium;
    delete globalThis.window;
    delete globalThis.document;
  }
});
