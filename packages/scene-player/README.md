# Scene player

Three.js display rules shared by the Web Scene Editor, the screenshot renderer and
every AR player (WeChat mini program, mobile web, iOS). One implementation replaces
the copies that used to be compared by the cross-runtime tests. The decision and
the package layout are in [ADR 0004](../../docs/adr/0004-shared-ar-runtime.md).

| Module | Rule |
| --- | --- |
| `pivot.js` | A model rests with the bottom center of its bounds on the instance origin. |
| `camera-clipping.js` | The far plane covers the current content. The host chooses the minimum: 100 m in the editor, 300 m on phones. |
| `materials.js` | Each instance fades on its own material clones; a faded surface stops writing depth. |
| `animation.js` | A clip is chosen by index or by a name that only one clip carries. The scene clock sets its time. |
| `models.js` | Model templates are reference counted. A clone frees its skeletons; the cache frees shared geometry, materials and textures. |
| `gltf.js` | A glTF or GLB is parsed from bytes and images the host reads. Draco and Meshopt compression is refused, because phones cannot decode it. |
| `manifest.js` | A playback manifest is checked before any download starts. |
| `composition.js` | One scene clock drives every instance, group, model clip and media cue. |
| `media-state.js` | Where an audio or video source is in its file, whether it plays and how loud. The scene owns loops and trims; a source with an empty range does not play. |
| `surfaces.js` | Text, images, video and audio as scene surfaces. Decoding and sound are passed in by the host. |
| `text-asset.js` | Line breaking and the speech bubble for text content. |

## Rules for this package

- ES modules, plain JavaScript with `index.d.ts`. Three.js is a peer dependency pinned to the version in [Scene lighting](../scene-lighting/README.md).
- No platform objects (`wx`, `window`, `document`, `fetch`, …). ESLint enforces this. Loading, decoding, networking and timers that depend on the platform are passed in by the host.
- Other shared packages are imported by relative path (`../scene-lighting/index.js`), so the mini program's snapshot needs no resolver configuration.

## Consumers

- **Web**: `import { … } from '@/packages/scene-player'`.
- **Mini program**: `npm run sync:shared` in that repository copies this package into `vendor/shared/` and rebuilds its runtime bundle. Its `npm test` then runs on the bundle.

After a change run `npm run test:unit` and `npm run test:cross-runtime` here, then sync and run `npm test` in the mini program.
