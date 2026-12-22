/**
 * 资产管理模块
 */

import {
  BILLBOARD_CONFIG,
  FOCUS_MARKER_CONFIG,
  CAMERA_CONFIG,
} from "../utils/config.js";
import { getViewer, flyTo } from "./viewerManager.js";
import {
  createTextCanvas,
  createImageCanvas,
  createIconCanvas,
  getImageCacheSize,
} from "../renderers/canvasRenderers.js";
import { createAnchorCanvas } from "../renderers/anchorRenderer.js";
import { createAudioCanvas } from "../renderers/audioRenderer.js";
import { createLinkCanvas } from "../renderers/linkRenderer.js";
import {
  createAnchorConnectionLines,
  clearAnchorConnectionLines,
} from "./anchorConnectionManager.js";
import { createDotImage, invalidateDetailImage, updateAllLODs } from "../utils/lodManager.js";
import {
  registerAudioAsset,
  unregisterAudioAsset,
  clearAllAudio,
  startAudioUpdate,
} from "./audioManager.js";

let assetBillboards = []; // 存储 asset 标记
let focusMarkerEntity = null; // 存储聚焦标记
let focusMarkerTimer = null; // 聚焦标记自动消失定时器
let currentAssets = []; // 存储当前显示的assets数据（用于LOD）
const assetsById = new Map();
const billboardsById = new Map();
let connectionKey = "";
let lodListening = false;

// 聚焦标记在飞行到位后额外停留的时长（毫秒），避免长时间占用画面
const FOCUS_MARKER_LINGER_MS = 2000;

/**
 * 在地图上显示 assets
 * @param {Array} assets - 资产数组
 */
export function displayAssets(assets) {
  const viewer = getViewer();
  if (!viewer) {
    console.warn("Viewer not initialized");
    return;
  }

  const incoming = new Map(assets.filter((asset) =>
    Number.isFinite(asset.metadata?.longitude) && Number.isFinite(asset.metadata?.latitude)
  ).map((asset) => [asset.id, asset]));

  // Content resolves one placement at a time. Keep existing entities and textures:
  // rebuilding the whole collection on every response grows Cesium's texture atlas.
  viewer.entities.suspendEvents();
  try {
    for (const [id, entity] of billboardsById) {
      if (incoming.has(id)) continue;
      viewer.entities.remove(entity);
      unregisterAudioAsset(id);
      invalidateDetailImage(entity);
      billboardsById.delete(id);
      assetsById.delete(id);
    }
    for (const [id, asset] of incoming) {
      const previous = assetsById.get(id);
      let entity = billboardsById.get(id);
      const { longitude, latitude, height } = asset.metadata;
      if (!entity) {
        entity = createBillboard(asset, longitude, latitude, height);
        billboardsById.set(id, entity);
      } else {
        // Compare with the live position, so resending unchanged data still
        // snaps back an optimistic drag that the server refused.
        const position = Cesium.Cartesian3.fromDegrees(longitude, latitude, height || 0);
        if (!Cesium.Cartesian3.equals(entity.position.getValue(viewer.clock.currentTime), position)) {
          entity.position = position;
        }
        if (previous.file_type !== asset.file_type || previous.file_url !== asset.file_url ||
            previous.text_content !== asset.text_content || previous.name !== asset.name ||
            previous.metadata.duration !== asset.metadata.duration) {
          invalidateDetailImage(entity);
          entity.billboard.image = createDotImage(asset.file_type);
          entity.billboard.scale = 1.0;
          entity.properties.lodLevel = "dot";
          entity.properties.fileType = asset.file_type;
          entity.properties.fileUrl = asset.file_url;
        }
        if (previous.file_type !== asset.file_type || previous.file_url !== asset.file_url) {
          unregisterAudioAsset(id);
          registerAudioAsset(asset, entity);
        }
      }
      assetsById.set(id, asset);
    }
    currentAssets = [...incoming.values()];
    assetBillboards = [...billboardsById.values()];

    // Content-only changes don't affect anchor connections.
    const nextConnectionKey = JSON.stringify(currentAssets.filter((asset) =>
      asset.anchor_id || asset.file_type === "anchor"
    ).map((asset) => [asset.id, asset.file_type, asset.anchor_id,
      asset.metadata.longitude, asset.metadata.latitude, asset.metadata.height]));
    if (nextConnectionKey !== connectionKey) {
      clearAnchorConnectionLines();
      createAnchorConnectionLines(currentAssets);
      connectionKey = nextConnectionKey;
    }
  } finally {
    viewer.entities.resumeEvents();
  }

  // 启动LOD更新
  startLODUpdate();

  // 启动音频距离检测
  startAudioUpdate();
}

/**
 * 创建Billboard
 * @param {Object} asset - 资产对象
 * @param {number} longitude - 经度
 * @param {number} latitude - 纬度
 * @param {number} height - 高度
 */
function createBillboard(asset, longitude, latitude, height) {
  const viewer = getViewer();
  if (!viewer) return;

  // 初始使用点显示（LOD会根据距离自动切换）
  const billboardImage = createDotImage(asset.file_type);

  const entity = viewer.entities.add({
    position: Cesium.Cartesian3.fromDegrees(longitude, latitude, height || 0),
    billboard: {
      image: billboardImage,
      scale: 1.0,
      verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
      scaleByDistance: new Cesium.NearFarScalar(
        BILLBOARD_CONFIG.scaleByDistanceNear,
        BILLBOARD_CONFIG.scaleByDistanceNearValue,
        BILLBOARD_CONFIG.scaleByDistanceFar,
        BILLBOARD_CONFIG.scaleByDistanceFarValue
      ),
      sizeInMeters: false,
      pixelOffsetScaleByDistance: undefined,
      imageSubRegion: undefined,
    },
    properties: {
      assetId: asset.id,
      fileType: asset.file_type,
      fileUrl: asset.file_url,
      lodLevel: "dot", // 初始LOD级别
    },
  });

  // 如果是音频类型，注册到音频管理器
  if (asset.file_type === "audio") {
    registerAudioAsset(asset, entity);
  }

  return entity;
}

/**
 * 清除所有资产标记
 */
export function clearAssetBillboards() {
  const viewer = getViewer();
  if (!viewer) return;

  assetBillboards.forEach((entity) => {
    viewer.entities.remove(entity);
    invalidateDetailImage(entity);
  });
  assetBillboards = [];
  currentAssets = [];
  assetsById.clear();
  billboardsById.clear();
  connectionKey = "";

  // 清除锚点关联线
  clearAnchorConnectionLines();

  // 停止LOD更新
  stopLODUpdate();

  // 清除所有音频
  clearAllAudio();

  console.log(`已清除billboards，图片缓存保留: ${getImageCacheSize()} 个`);
}

/**
 * 根据文件类型返回对应的 billboard 图标
 * @param {Object} asset - 资产对象
 * @returns {HTMLCanvasElement|Promise<HTMLCanvasElement>} - Canvas元素或Promise
 */
function _getBillboardImage(asset) {
  const { file_type, file_url, text_content, name, metadata } = asset;

  // 处理锚点类型
  if (file_type === "anchor") {
    return createAnchorCanvas(name, text_content);
  }

  // 处理音频类型
  if (file_type === "audio") {
    return createAudioCanvas(name || file_url?.split("/").pop(), metadata);
  }

  // 处理链接类型
  if (file_type === "link") {
    return createLinkCanvas(name, metadata);
  }

  // 处理文本类型
  if (file_type === "text" && text_content) {
    return createTextCanvas(text_content);
  }

  // 如果是图片类型且有 URL，预加载图片并绘制到canvas
  if (file_type === "image" && file_url) {
    return createImageCanvas(file_url);
  }

  // 其他类型使用简单图标
  return createIconCanvas(file_type);
}

/**
 * 聚焦到指定资产
 * @param {Object} assetData - 资产数据
 */
export function focusOnAsset(assetData) {
  const { id, longitude, latitude, height } = assetData;

  if (longitude === undefined || latitude === undefined) {
    console.warn("资产位置信息不完整:", assetData);
    return;
  }

  console.log(
    `聚焦到资产: ${id} (${longitude.toFixed(6)}°, ${latitude.toFixed(6)}°)`
  );

  focusLocation(longitude, latitude, height || 0);
}

// A search result shares the short-lived highlight, never the placement ID,
// selection or the marker used for an explicit map pick.
export function focusLocation(longitude, latitude, height, offset) {
  const viewer = getViewer();
  if (!viewer) return;

  // 创建目标位置
  const position = Cesium.Cartesian3.fromDegrees(
    longitude,
    latitude,
    height || 0
  );

  // 移除之前的聚焦标记
  clearFocusMarker();

  // 在目标位置添加高亮标记
  focusMarkerEntity = viewer.entities.add({
    position: position,
    point: {
      pixelSize: FOCUS_MARKER_CONFIG.pointSize,
      color: FOCUS_MARKER_CONFIG.pointColor,
      outlineColor: FOCUS_MARKER_CONFIG.outlineColor,
      outlineWidth: FOCUS_MARKER_CONFIG.outlineWidth,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
    ellipse: {
      semiMinorAxis: FOCUS_MARKER_CONFIG.ellipseSemiAxis,
      semiMajorAxis: FOCUS_MARKER_CONFIG.ellipseSemiAxis,
      height: height || 0,
      material: new Cesium.ColorMaterialProperty(
        FOCUS_MARKER_CONFIG.pointColor.withAlpha(
          FOCUS_MARKER_CONFIG.ellipseAlpha
        )
      ),
      outline: true,
      outlineColor: FOCUS_MARKER_CONFIG.pointColor,
      outlineWidth: 2,
    },
  });

  // 平滑飞行到目标位置
  flyTo(longitude, latitude, height, { offset });

  // 飞行到位后再停留 2 秒自动移除聚焦标记，避免长时间占用画面
  focusMarkerTimer = setTimeout(
    () => clearFocusMarker(),
    CAMERA_CONFIG.flyDuration * 1000 + FOCUS_MARKER_LINGER_MS,
  );
}

/**
 * 清除聚焦标记
 */
export function clearFocusMarker() {
  const viewer = getViewer();
  if (!viewer) return;

  if (focusMarkerTimer) {
    clearTimeout(focusMarkerTimer);
    focusMarkerTimer = null;
  }

  if (focusMarkerEntity) {
    viewer.entities.remove(focusMarkerEntity);
    focusMarkerEntity = null;
  }
}

/**
 * 获取所有资产标记
 * @returns {Array} - 资产标记数组
 */
export function getAssetBillboards() {
  return assetBillboards;
}

/**
 * 按 assetId 查找 billboard 实体
 * @param {string} id
 * @returns {Cesium.Entity|null}
 */
export function getEntityByAssetId(id) {
  return billboardsById.get(id) || null;
}

/**
 * 更新实体位置（经纬度 + 高度）。用于拖动素材实时改坐标。
 * @param {Cesium.Entity} entity
 * @param {number} longitude
 * @param {number} latitude
 * @param {number} height
 */
export function setEntityPositionDegrees(entity, longitude, latitude, height) {
  if (!entity) return;
  entity.position = Cesium.Cartesian3.fromDegrees(
    longitude,
    latitude,
    height || 0,
  );
}

/**
 * 启动LOD更新
 */
function startLODUpdate() {
  const viewer = getViewer();
  if (!viewer) return;

  if (!lodListening) {
    viewer.camera.moveEnd.addEventListener(updateLOD);
    lodListening = true;
  }

  // 初始更新一次
  updateLOD();
}

/**
 * 停止LOD更新
 */
function stopLODUpdate() {
  const viewer = getViewer();
  if (!viewer) return;

  viewer.camera.moveEnd.removeEventListener(updateLOD);
  lodListening = false;
}

/**
 * 更新LOD
 */
function updateLOD() {
  updateAllLODs(assetBillboards, currentAssets);
}
