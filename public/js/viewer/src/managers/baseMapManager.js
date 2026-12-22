import { isTiandituRegion } from "../utils/tiandituRegion.js";

/**
 * 天地图 WMTS 图层（球面墨卡托 "w" 瓦片集，EPSG:3857）
 * @param {"vec" | "cva" | "img" | "cia"} layer
 */
function tiandituLayer(layer, key) {
  return new Cesium.WebMapTileServiceImageryProvider({
    url: `https://t{s}.tianditu.gov.cn/${layer}_w/wmts?tk=${encodeURIComponent(key)}`,
    layer,
    style: "default",
    format: "tiles",
    tileMatrixSetID: "w",
    subdomains: ["0", "1", "2", "3", "4", "5", "6", "7"],
    maximumLevel: 18,
    credit: new Cesium.Credit("天地图", true),
  });
}

function notify(type, payload) {
  if (window.parent !== window) {
    window.parent.postMessage({ source: "viewer", version: 1, type, payload }, window.location.origin);
  }
}

// Sample the actual screen footprint. A corner that sees space means the
// horizon is visible, even if the view remains centered on a Chinese city.
function viewRegion({ camera, canvas }) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  function inside(x, y) {
    const point = camera.pickEllipsoid(new Cesium.Cartesian2(x * width, y * height));
    if (!point) return false;
    const { longitude, latitude } = Cesium.Cartographic.fromCartesian(point);
    return isTiandituRegion(Cesium.Math.toDegrees(longitude), Cesium.Math.toDegrees(latitude));
  }
  if (!inside(0.5, 0.5)) return "world";
  for (const t of [0, 0.25, 0.5, 0.75]) {
    if (!inside(t, 0) || !inside(1, t) || !inside(1 - t, 1) || !inside(0, 1 - t)) return "mixed";
  }
  return "local";
}

// Let the native picker own both sets of layers. Its selection setter removes
// only the previous base imagery and leaves entities, 3D tiles and the camera intact.
export function manageBaseMaps(viewer, key) {
  const picker = viewer.baseLayerPicker.viewModel;
  let region;
  let mode = "street";
  let worldImagery;
  let worldTerrain;
  let localModel;

  function showWorld() {
    if (!picker.imageryProviderViewModels.length) {
      picker.imageryProviderViewModels = Cesium.createDefaultImageryProviderViewModels();
    }
    picker.selectedImagery = worldImagery ?? picker.imageryProviderViewModels[0];
    if (worldTerrain) picker.selectedTerrain = worldTerrain;
  }

  function showTianditu() {
    const layers = mode === "street" ? ["vec", "cva"] : ["img", "cia"];
    const model = new Cesium.ProviderViewModel({
      name: "天地图",
      tooltip: "天地图",
      iconUrl: "", // The native picker is hidden while the host owns the controls.
      creationFunction: () => layers.map((layer) => {
        const provider = tiandituLayer(layer, key);
        provider.errorEvent.addEventListener(({ error }) => {
          if (picker.selectedImagery !== model || ![401, 403, 429].includes(error?.statusCode)) return;
          // A rejection can arrive before Cesium reports the zoom. Recheck
          // the footprint and never leave the globe without a base layer.
          syncView();
          if (region !== "local") return;
          showWorld();
          notify("BASE_MAP_ERROR", { mode });
        });
        return provider;
      }),
    });
    picker.selectedTerrain = picker.terrainProviderViewModels[0];
    localModel = model;
    picker.selectedImagery = model;
  }

  function changeRegion(next) {
    if (region === next) return;
    const previous = region;
    region = next;
    const domestic = next === "local";
    const mixed = next === "mixed";
    document.documentElement.classList.toggle("tianditu", domestic);
    document.documentElement.classList.toggle("map-search", domestic || mixed);
    if (domestic) {
      worldImagery = picker.selectedImagery;
      worldTerrain = picker.selectedTerrain;
      showTianditu();
    } else if (previous === undefined || previous === "local") {
      showWorld();
    }
    notify("BASE_MAP_REGION", { domestic, mixed });
  }

  function syncView() {
    changeRegion(viewRegion(viewer));
  }

  // Leave local imagery during a zoom or flight, but only switch back once
  // the camera settles. This avoids repeated swaps near the boundary.
  viewer.camera.changed.addEventListener(() => {
    if (region === "local") syncView();
  });
  viewer.camera.moveEnd.addEventListener(() => {
    if (region !== undefined) syncView();
  });

  // An embedded viewer waits for the host's initial focus or SET_BASE_MAP.
  // The initial camera's moveEnd can precede either on a slow first render.
  if (window.parent === window) syncView();

  return {
    prepareFlight(longitude, latitude) {
      // Switch before a flight abroad. On return wait until the camera arrives
      // so Tianditu is never asked for the overseas departure point.
      if (!isTiandituRegion(longitude, latitude)) changeRegion("world");
      else if (region === undefined) syncView();
    },
    setMode(next) {
      if (next !== "street" && next !== "satellite") return;
      if (mode === next && localModel && picker.selectedImagery === localModel) return;
      mode = next;
      if (region === undefined) syncView();
      else if (region === "local") showTianditu();
    },
  };
}
