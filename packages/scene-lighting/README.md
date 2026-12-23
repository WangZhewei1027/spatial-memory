# Scene lighting

Shared Three.js rendering policy for the Web Scene Editor, local screenshot renderer,
and WeChat AR runtime. Scene Core remains independent of rendering.

All hosts pin Three.js **0.183.2**, use sRGB output, `NoToneMapping`, exposure 1,
disabled shadows and no MSAA. The studio is a prefiltered `RoomEnvironment` (128 px
faces, sigma 0.04) baked into `studio-data.js` and uploaded as a half-float texture.
Do not generate it at runtime: `PMREMGenerator` renders into half-float targets, an
optional capability that some phones lack. There it leaves an empty texture without
reporting an error, so fully metallic models turn black and everything else darkens.
Run `node packages/scene-lighting/bake-studio.mjs` after changing the pinned Three
version. One rig owns and disposes one environment texture. No environment URL,
download or device light estimate is part of this contract.

`createTextTexture(canvas, text)` rasterizes spatial text for both hosts, so wrapping,
filtering and glyph edges stay identical. Fonts still depend on the device.

`content.lighting` is optional in document schema 6. When present, it must contain
all fields in `DEFAULT_SCENE_LIGHTING`; unknown keys, invalid colors, non-finite
numbers and out-of-range values are rejected by both server and mobile validator.
Explicit lighting compiles to playback schema **10**, including when a viewer
position is also present. Older documents use the same defaults on current hosts.

| Field | Range / values |
| --- | --- |
| `ambientColor`, `directionalColor` | `#RRGGBB` |
| `ambientIntensity`, `directionalIntensity` | 0–10 |
| `azimuth`, `environmentRotation` | −180–180 degrees |
| `elevation` | −90–90 degrees |
| `environment` | `studio`, `none` |
| `environmentIntensity` | 0–5 |

Light and environment directions are scene-local. `apply(settings, placement)`
rotates them with the placed scene and positions the directional-light target at
its world origin. `renderSceneContent` renders regular AR objects with defaults
and each Scene with its own rig settings, retaining the framebuffer and depth.
Scene visibility is restored in `finally`. Glass (`KHR_materials_transmission`) reads
an off-screen copy of the scene, so content with such materials first copies the
framebuffer and shows the camera image through the glass. Independent translucent scenes are
drawn far-to-near by root position; intersecting translucent geometry across
different Scenes still has the usual object-sorting limitation.

Update the pinned mini-program package and generated renderer together:

```sh
npm pack ./packages/scene-lighting --pack-destination ../spatial-memory-mini-program/vendor
cd ../spatial-memory-mini-program
npm install --ignore-scripts ./vendor/spatial-memory-scene-lighting-1.1.0.tgz
npm run build:xr-three-lab
npm test
```

Web `npm run test:cross-runtime` includes GPU pixel comparisons of the actual
Web renderer and bundled mini renderer, metallic/rough materials, lighting and
environment controls, and rotated AR placement. `test-scene-pipeline-parity.mjs` runs
real GLBs and text through the editor adapter and the mini-program player, including
glass and a phone GPU without float render targets. The browser fixture holds GPU,
camera projection and resolution constant. Real-device camera images, optics,
display color and native decoding remain device-dependent and require phone
acceptance; matching shader output is not a claim of identical camera backgrounds.
