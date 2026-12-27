# @spatial-memory/ar-features

AR 视图的逻辑：图像识别、普通素材的排队与放置、特效、各活动在 AR 里的图层、场景预览和定位。微信小程序、手机网页和 iOS 使用同一份文件。设计决定见 [`docs/adr/0004-shared-ar-runtime.md`](../../docs/adr/0004-shared-ar-runtime.md)。

| 目录 | 内容 | 在小程序里的位置 |
| --- | --- | --- |
| `view/core.js` | 初始状态、生命周期和核心方法 | `components/xr-start/core.js` |
| `view/matching/` | 图像识别：候选、参考图、注意力判断、诊断 | `components/xr-start/matching/` |
| `view/assets/` | 素材队列与各类型的放置 | `components/xr-start/assets/` |
| `view/effects/`、`view/render-modules/` | 彩带、避让，渲染层的登记 | 同名目录 |
| `view/scene-preview.js`、`view/scene-vps.js`、`view/vps-correction.js` | 场景预览、定位、多帧确认与平滑纠偏 | 同名文件 |
| `activities/` | 弹幕和林路在 AR 里的图层 | `activities/` |
| `image-matcher/` | 识别的判定规则和模型规格 | `lib/image-matcher/` |
| `vps-pose.js` | 定位结果到相机姿态的换算 | `utils/vps-pose.js` |

## 写法

- **CommonJS。** 这些文件来自小程序，原样分发回去：小程序的 `npm run sync:shared` 把每个文件写到上表的位置，只改写 `require` 的路径。小程序的测试直接读取这些文件，所以它们保持 CommonJS，暂不打进 Three 的 bundle。
- **视图是一组方法，宿主是 `this`。** `view/core.js` 导出 `initialData()`、`lifecycle` 和 `methods`。宿主对象保存公开状态 `data`，提供 `setData(patch)` 和 `triggerEvent(name, detail)`；页面传入的 `sceneId`、`sceneOrganizationId`、`width`、`height` 也放在 `data` 里。小程序的宿主是组件实例，网页和 iOS 的宿主是一个普通对象。共享代码只通过这两个函数输出状态和事件。
- **不使用平台对象。** `wx`、`window`、`document`、`fetch` 等由 ESLint 禁止。需要平台的地方写成 `require("#host/<名字>")`，各端在打包时把 `#host/` 指到自己的实现。

## 宿主模块

| `#host/…` | 用到的导出 | 小程序的实现 |
| --- | --- | --- |
| `three` | `THREE` | `lib/three-runtime/runtime` |
| `ar-runtime` | `ARRuntime` | `lib/three-runtime/ar-runtime` |
| `resources` | `ModelCache`、`disposeTree`、`download`、`removeFile`、`loadTexture` | `lib/three-runtime/resources` |
| `text` | `createTextAsset`、`layoutText`、`splitGraphemes` | `lib/three-runtime/text` |
| `video` | `createVideo` | `lib/three-runtime/video` |
| `audio-output` | `ensureMediaAudioOutput` | `lib/three-runtime/audio-output` |
| `viewport-frame` | `ViewportFrameReader` | `lib/three-runtime/viewport-frame` |
| `pose-matrix` | `validMatrix` | `lib/three-runtime/vk-renderer` |
| `scene-core` | `scenePlacementFromCamera` | `lib/scene-runtime/vendor/scene-core` |
| `composition` | `createCompositionPlayer` | `lib/scene-runtime/composition` |
| `image-matcher-client` | `ImageMatcher` | `lib/image-matcher/client` |
| `image-matcher-build` | `input`、`output`、`modelBytes`、`wasmPath`、`modelPaths` | `lib/image-matcher/build-info` |
| `backend` | `CONFIG`、`backendRpc`、`fetchWorkspaces`、`fetchActivityRecords`、`fetchAnchorCandidates`、`fetchAnchorContent`、`fetchScenePreview`、`locateSceneVpsFrame` | `utils/backend`（来自 `ar-data`） |
| `report-error` | `reportError`、`visitorMessage` | `utils/report-error`（来自 `ar-data`） |
| `activity-state` | `validActivityLocation`、`withinActivityScope`、`activityDistance` | `utils/activity-state`（来自 `ar-data`） |
| `map-config` | `parseMapConfig` | `utils/map-config`（来自 `ar-data`） |
| `camera-environment` | `usesSimulatedCamera` | `utils/camera-environment` |
| `activities/registry`、`activities/index`、`activities/discovery` | `activityDefinitions`；登记各活动；`requestActivities` 和三个序号函数 | `activities/` 下的同名文件 |
| `activities/danmaku/policy`、`activities/forest/{api,location,participant,state}` | 各活动的规则和请求 | 同名文件（来自 `ar-data`） |
| `device` | `createOffscreenCanvas`、`createInnerAudioContext`、`getLocation`、`startLocationUpdate`、`onLocationChange`、`offLocationChange`、`getDeviceInfo`、`getAppBaseInfo` | `wx` 本身；其他端提供同样形状的函数 |

`scripts/test-ar-features.ts` 检查这张表和代码一致。

## 修改之后

```bash
npm run check:fast                # 本仓库：lint 和单元测试
```

提交后在小程序仓库运行 `npm run sync:shared` 和 `npm test`；小程序的测试是这些文件的验收测试。
