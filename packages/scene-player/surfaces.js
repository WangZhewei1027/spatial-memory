import { DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { createTextTexture } from '../scene-lighting/index.js';
import { DEFAULT_MEDIA, sampleMediaPlayback } from './media-state.js';
import { disposeTree } from './models.js';

/**
 * Builds the scene's text, images, video and audio on one platform.
 *
 * - `loadTexture(url, { canvas })` resolves a Three texture with a decoded image;
 * - `createTextCanvas()` returns a 2D canvas for rasterizing text;
 * - `createMediaContext()` returns what the audio and video of one scene share, with
 *   `onDispose(callback)`, `disposed` and `dispose()`;
 * - `createAudioPlayback`, `createVideoPlayback` and `createVideoSoundtrack` decode and
 *   play. Each resolves an object with `sync(...)`, `dispose()` and its `duration`.
 */
export function createSurfaceFactory({ loadTexture, createTextCanvas, createMediaContext, createAudioPlayback, createVideoPlayback, createVideoSoundtrack }) {
return async function createSceneSurface(instance, resource, options = {}) {
  const { canvas, onError = () => {}, onWarning, onDiagnostic = () => {}, isCancelled = () => false } = options;
  function warn(error) {
    if (disposed) return;
    try { if (onWarning) onWarning(error); else console.warn("[scene-runtime] 媒体声音不可用", error); } catch (_) {}
  }
  const object = new Group(), materials = [];
  const kind = instance.text ? "text" : resource?.kind;
  const settings = { ...DEFAULT_MEDIA, ...instance.media };
  let audio = null, video = null, disposed = false, mediaGeneration = 0, preparing = null, latest = null;
  let videoMaterial, resizeVideo;
  const pendingCancels = new Set();
  function cancelPending() { for (const cancel of pendingCancels) cancel(); pendingCancels.clear(); }
  const ownsContext = !options.mediaContext;
  const mediaContext = options.mediaContext || createMediaContext();
  const unregister = mediaContext.onDispose(dispose);
  const context = {
    onError(error) { dispose(); onError(error); },
    isCancelled: () => disposed || mediaContext.disposed || isCancelled(), mediaContext, onDiagnostic,
  };
  function plane(material, width, height) {
    materials.push(material);
    const mesh = new Mesh(new PlaneGeometry(1, 1), material);
    mesh.scale.set(width, height, 1); mesh.position.y = height / 2; object.add(mesh);
    return (imageWidth, imageHeight) => {
      if (!(imageWidth > 0 && imageHeight > 0)) return;
      const h = 2 * imageHeight / imageWidth; mesh.scale.set(2, h, 1); mesh.position.y = h / 2;
    };
  }
  function dispose() {
    if (disposed) return;
    disposed = true; mediaGeneration++; cancelPending(); audio?.dispose(); video?.dispose();
    unregister();
    disposeTree(object); object.clear();
    if (ownsContext) mediaContext.dispose();
  }
  function syncMedia() {
    if (!latest || disposed) return;
    const { time, playing, sceneDuration, spatial, revision } = latest;
    const duration = video?.duration ?? audio?.duration;
    const { sourceTime, shouldPlay, volume, cycle } = sampleMediaPlayback(instance, time, playing, sceneDuration, duration, spatial?.gain);
    // Visual opacity is independent from soundtrack volume. Native streaming
    // audio exposes gain only; keep streaming instead of downloading PCM to pan.
    audio?.sync(sourceTime, shouldPlay, volume, { revision, cycle });
    video?.sync(sourceTime, shouldPlay, duration);
  }
  function prepare() {
    const generation = ++mediaGeneration;
    const localContext = { ...context, isCancelled: () => generation !== mediaGeneration || context.isCancelled(),
      onCancel(cleanup) { pendingCancels.add(cleanup); return () => pendingCancels.delete(cleanup); },
    };
    preparing = (async () => {
      let nextAudio, nextVideo;
      try {
        if (kind === "audio") nextAudio = await createAudioPlayback(resource.url, settings, localContext);
        else {
          nextVideo = await createVideoPlayback(resource.url, videoMaterial, resizeVideo, localContext);
          if (!settings.muted && nextVideo.hasAudio) {
            // A video's sound is secondary: losing it keeps the picture playing
            // and is reported as a warning instead of failing the whole scene.
            let soundtrack = null;
            const soundContext = { ...localContext,
              onError(error) { if (audio === soundtrack && soundtrack) { audio = null; soundtrack.dispose(); } warn(error); },
            };
            try {
              soundtrack = nextAudio = nextVideo.path === resource.url
                ? await createVideoSoundtrack(nextVideo.path, soundContext)
                : await createAudioPlayback(nextVideo.path, settings, { ...soundContext, forceBuffered: true });
            } catch (error) {
              if (localContext.isCancelled()) throw error;
              warn(error); nextAudio = undefined;
            }
          }
        }
        if (localContext.isCancelled()) { nextAudio?.dispose(); nextVideo?.dispose(); return; }
        audio = nextAudio || null; video = nextVideo || null; syncMedia();
      } catch (error) {
        nextAudio?.dispose(); nextVideo?.dispose();
        if (!localContext.isCancelled()) context.onError(error);
      } finally { if (generation === mediaGeneration) preparing = null; }
    })();
  }
  try {
    if (kind === "text") {
      const { texture, height } = createTextTexture(createTextCanvas(), instance.text);
      plane(new MeshBasicMaterial({ map: texture, transparent: true, side: DoubleSide, depthWrite: false, toneMapped: false }), instance.text.width, height);
    } else if (kind === "image") {
      const texture = await loadTexture(resource.url, { canvas });
      if (context.isCancelled()) { texture.dispose(); texture.image = null; throw new Error("演出图片加载已取消"); }
      const resize = plane(new MeshBasicMaterial({ map: texture, transparent: true, side: DoubleSide, toneMapped: false }), 2, 1.5);
      resize(texture.image.width, texture.image.height);
    } else if (kind === "audio") {
      // Native sources are allocated only when their timeline preload window opens.
    } else if (kind === "video") {
      videoMaterial = new MeshBasicMaterial({ side: DoubleSide, toneMapped: false });
      resizeVideo = plane(videoMaterial, 2, 1.125);
    } else throw new Error(`不支持的演出素材类型: ${kind}`);
    if (context.isCancelled()) throw new Error("演出素材加载已取消");
    return {
      object, materials,
      get audio() { return audio; }, get video() { return video; },
      sync(time, playing, sceneDuration, prepared = true, spatial, revision = 0) {
        if (disposed) return;
        latest = { time, playing, sceneDuration, spatial, revision };
        if (!prepared) {
          mediaGeneration++; cancelPending(); audio?.dispose(); video?.dispose(); audio = video = null; preparing = null;
          return;
        }
        if ((kind === "audio" || kind === "video") && !audio && !video && !preparing) prepare();
        syncMedia();
      },
      dispose,
    };
  } catch (error) { dispose(); throw error; }
};
}
