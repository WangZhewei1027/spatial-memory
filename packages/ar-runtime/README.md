# AR runtime

The camera picture, the camera pose, render layers and the frame loop for every AR
player: the WeChat mini program, the mobile web page and the iOS app. Features draw
through layers and never touch the renderer or the camera session themselves. The
decision behind this package is [ADR 0004](../../docs/adr/0004-shared-ar-runtime.md).

| Module | What it does |
| --- | --- |
| `ar-runtime.js` | `ARRuntime`: one canvas, one WebGL 2 renderer, one camera session. Draws the camera picture, waits for a valid pose, then ticks the host and the layers. |
| `render-layers.js` | `RenderLayers`: independent scenes on one renderer. A layer owns what it mounts, a failing layer is switched off, and work started before a reset cannot mount afterwards. |
| `camera-session.js` | `CameraSessionController`: starts and stops the platform's AR engine, paces frames to 30 a second and guards against late callbacks. |
| `camera-frame.js` | Copies a camera pose into a Three camera, applies a plane hit, and draws the camera picture from its Y and UV textures. |
| `simulated-camera.js` | A fixed viewpoint driven by the canvas clock, for development tools without a camera. |
| `viewport-frame.js` | Reads the displayed camera picture back for visual positioning. |
| `webgl.js` | WebGL 2 capability check, a canvas facade for Three, and renderer disposal. |

## What a host provides

The engine is reached through an object shaped like WeChat's VisionKit v2. VisionKit is
used as it is; other engines are adapted to that shape by their hosts.

```js
new ARRuntime(canvas, {
  width, height, onReady, onTick, onState,
  camera: {
    api,            // { createVKSession(config) → session with start, getVKFrame, hitTest, state … }
    name: 'ARKit',  // what messages call the engine: "VisionKit", "ARKit", "8th Wall"
    metricName,     // optional, when the metric mode has its own name ("VisionKit v2")
    describeStartError, // optional: the platform's wording for a start failure
  },
});
```

`canvas` needs `getContext('webgl2')`, `width`, `height`, and for the simulated camera
`requestAnimationFrame` / `cancelAnimationFrame`. `platform.probe`,
`platform.createRenderer` and `platform.createBackground` replace the WebGL check, the
renderer and the camera picture; tests use them to run without a GPU.

The controller requests forced v2 first. A host can provide `camera.shouldRetryV1`
to accept an SDK downgrade or retry once with v1 on a compatibility error. The
old session is released before retrying. V1 uses a single center hit to establish
the reference plane, and its distances are relative. Consumers that save metric
positions must require v2. Sessions with `planeHitTest` always require v2.

## Rules for this package

The rules of [Scene player](../scene-player/README.md) apply: ES modules, no platform
objects, relative imports between shared packages. Messages name the engine through
`camera.name`, never a fixed product.

After a change run `npm run test:unit` and `npm run test:cross-runtime` here, then
`npm run sync:shared` and `npm test` in the mini program.
