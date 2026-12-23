// One scene clock drives model animation, spatial surfaces and native media.
// The host owns placement/frame scheduling; this player owns every loaded instance.
import { AnimationMixer, Group, Vector3 } from 'three';
import { createSceneCore, clipTime as coreClipTime, samplePresentation, sampleSpatialAudio, mediaPreloadIds } from '../scene-core/index.js';
import { DEFAULT_SCENE_LIGHTING } from '../scene-lighting/index.js';
import { selectClip, startClip } from './animation.js';
import { validateManifest } from './manifest.js';
import { applyOpacity, isolateMaterials, materialRecord } from './materials.js';
import { disposeTree } from './models.js';
import { groundPivot } from './pivot.js';

export function clipTime(local, clipDuration, loop) {
  return coreClipTime(local, { startSeconds: 0, loop }, clipDuration);
}
function tagError(error, fields) {
  return Object.assign(error instanceof Error ? error : new Error(error?.errMsg || String(error)), fields);
}

/**
 * Plays one scene: every instance, group, clip and media cue follows the scene clock.
 *
 * The host passes what depends on the platform:
 * - `loadModel(url)` resolves `{ object, animations, release }`, a clone the player may change;
 * - `createSurface(instance, resource, options)` builds text, images, video and audio
 *   (see `createSurfaceFactory`), and `createMediaContext()` what those surfaces share;
 * - `getListenerCamera()` returns the camera that hears spatial audio.
 */
export function createCompositionPlayer(manifest, { loadModel, canvas, onState, onWarning, onDiagnostic, createSurface, createMediaContext, getListenerCamera } = {}) {
  const content = manifest && manifest.content;
  const root = new Group();
  root.name = `scene:${manifest?.assetId || ""}`;
  const instances = [], groups = new Map(), animated = [], unbind = [];
  const listener = { position: new Vector3(), forward: new Vector3(), up: new Vector3() };
  let core = null, mediaContext = null, cancelLoading = null;
  const duration = Number.isFinite(content?.durationSeconds) && content.durationSeconds > 0 ? content.durationSeconds : null;
  const sceneLoop = !!content?.loop;
  let state = "idle", t = 0, loadGeneration = 0, disposed = false, diagnostics = null, transportRevision = 0;
  const player = {
    kind: "composition",
    get state() { return state; },
    get root() { return root; },
    get viewerPosition() { return content?.viewerPosition; },
    get time() { return t; },
    get duration() { return duration; },
    get diagnostics() { return diagnostics; },
    get instances() { return instances; },
    load, play, pause, seek, restart, update, dispose,
    // Scene taps toggle the whole performance through the host, not an individual media clip.
    tap() { return false; },
  };

  function setState(next, message) {
    if (disposed && next !== "disposed") return;
    state = next;
    if (typeof onState === "function") {
      try { onState(next, message || "", player); }
      catch (error) { console.warn("[scene-runtime] onState 回调异常", error); }
    }
  }
  function releaseLoaded(loaded) {
    if (loaded.surface) { try { loaded.surface.dispose(); } catch (_) {} }
    if (loaded.handle) {
      try { disposeTree(loaded.handle.object); } catch (_) {}
      try { loaded.handle.release(); } catch (_) {}
    }
  }
  function teardownBuilt() {
    unbind.splice(0).forEach(stop => stop());
    core?.dispose(); core = null;
    for (const entry of instances) {
      if (entry.mixer) {
        try { entry.mixer.stopAllAction(); entry.mixer.uncacheRoot(entry.object); } catch (_) {}
      }
      // Surface adapters own their entire tree; models keep shared cache geometry/textures.
      releaseLoaded(entry);
      if (entry.handle) for (const original of entry.materials) {
        try { original.material.dispose(); } catch (_) {}
      }
    }
    instances.length = 0; animated.length = 0; groups.clear();
    root.removeFromParent(); root.clear();
    try { mediaContext?.dispose(); } catch (_) {}
    mediaContext = null;
  }
  function describe(error) {
    return { assetId: manifest?.assetId, instanceId: error.instanceId || null, alias: error.alias || null,
      kind: error.kind || "resource", message: error.message || String(error) };
  }
  function failRuntime(error) {
    if (disposed || state === "error") return;
    loadGeneration++;
    cancelLoading?.();
    diagnostics = describe(error);
    teardownBuilt();
    setState("error", diagnostics.message);
  }
  async function load() {
    if (disposed || (state !== "idle" && state !== "error")) return;
    diagnostics = null;
    const generation = ++loadGeneration;
    const acquired = [];
    let loadingError = null, cancelled = false;
    const cancel = () => {
      cancelled = true;
      acquired.splice(0).forEach(releaseLoaded);
    };
    const recordFailure = error => {
      loadingError = loadingError || error;
      cancel();
    };
    cancelLoading = cancel;
    setState("loading");
    try {
      // State observers may navigate away synchronously when loading starts.
      if (disposed || generation !== loadGeneration) return;
      const { list, groupList, resources, kindOf } = validateManifest(manifest);
      root.userData.sceneLighting = content.lighting || DEFAULT_SCENE_LIGHTING;
      if (list.some(inst => kindOf(inst) === "model") && !loadModel) throw tagError(new Error("缺少 ModelCache"), { kind: "protocol" });
      if (list.some(inst => kindOf(inst) !== "model")) {
        if (!createSurface) throw tagError(new Error("此平台不能显示场景中的文字、图片或音视频"), { kind: "protocol" });
        mediaContext = createMediaContext ? createMediaContext() : null;
      }
      const results = await Promise.allSettled(list.map(async inst => {
        const alias = inst.asset, kind = kindOf(inst);
        try {
          let loaded;
          if (kind === "model") loaded = { inst, alias, kind, handle: await loadModel(resources[alias].url) };
          else loaded = { inst, alias, kind, surface: await createSurface(inst, alias ? resources[alias] : undefined, {
            canvas, mediaContext,
            isCancelled: () => cancelled || disposed || generation !== loadGeneration,
            // Non-fatal media degradation (for example a lost video soundtrack).
            onWarning(error) {
              if (disposed || generation !== loadGeneration) return;
              const warning = tagError(error, { alias, instanceId: inst.id, kind: "media" });
              try { if (onWarning) onWarning(warning); else console.warn("[scene-runtime] 媒体降级", warning); } catch (_) {}
            },
            onDiagnostic(event) {
              if (disposed || generation !== loadGeneration || typeof onDiagnostic !== "function") return;
              try { onDiagnostic({ ...event, alias, instanceId: inst.id }); } catch (_) {}
            },
            onError(error) {
              if (disposed || generation !== loadGeneration) return;
              const failure = tagError(error, { alias, instanceId: inst.id, kind: "media" });
              if (state === "loading") recordFailure(failure);
              else failRuntime(failure);
            },
          }) };
          // A sibling can fail or the host can disappear while this operation is pending.
          if (cancelled || disposed || generation !== loadGeneration) releaseLoaded(loaded);
          else acquired.push(loaded);
          return loaded;
        } catch (error) {
          const failure = tagError(error, { alias, instanceId: inst.id, kind: "resource" });
          recordFailure(failure);
          throw failure;
        }
      }));
      if (disposed || generation !== loadGeneration) { acquired.splice(0).forEach(releaseLoaded); return; }
      const failed = results.find(result => result.status === "rejected");
      if (failed || loadingError) throw loadingError || failed.reason;
      for (const group of groupList) {
        const groupRoot = new Group(); groupRoot.name = `group:${group.id}`;
        groups.set(group.id, groupRoot);
      }
      for (const group of groupList) (groups.get(group.parent) || root).add(groups.get(group.id));
      for (const result of results) {
        const loaded = result.value, { inst, alias, kind, handle, surface } = loaded;
        const object = handle?.object || surface?.object;
        if (!object?.isObject3D) throw tagError(new Error("场景资源没有可渲染对象"), { alias, instanceId: inst.id, kind: "resource" });
        const instanceRoot = new Group(); instanceRoot.name = `instance:${inst.id}`;
        const entry = { id: inst.id, alias, kind, inst, instanceRoot, object, handle, surface, mixer: null, action: null, materials: [], worldPosition: new Vector3() };
        instances.push(entry); acquired.splice(acquired.indexOf(loaded), 1);
        if (handle) {
          // A model clone shares cache materials; fade settings must never mutate another instance.
          entry.materials = isolateMaterials(object);
          instanceRoot.add(groundPivot(object));
        } else {
          instanceRoot.add(object);
          entry.materials = (surface.materials || []).map(materialRecord);
        }
        (groups.get(inst.parent) || root).add(instanceRoot);
      }
      for (const entry of instances) {
        const { inst, alias, handle } = entry;
        if (inst.animation == null) continue;
        const clip = selectClip(handle.animations || [], inst.animation);
        if (!clip || !(clip.duration > 0)) throw tagError(new Error(`实例 ${inst.id} 指定的 clip 不存在、名称不唯一或时长无效`), { alias, instanceId: inst.id, kind: "animation" });
        const mixer = new AnimationMixer(handle.object), action = startClip(mixer, clip);
        entry.mixer = mixer; entry.action = action;
        animated.push({ action, mixer, startSeconds: inst.animation.startSeconds, loop: inst.animation.loop, clipDuration: clip.duration, lastClip: -1 });
      }
      core = createSceneCore({ content });
      for (const entry of instances) unbind.push(core.bind(entry.id, entry.instanceRoot));
      for (const [id, groupRoot] of groups) unbind.push(core.bind(id, groupRoot));
      core.seek(0); t = 0;
      if (evaluate(0, false)) {
        if (loadingError) throw loadingError;
        setState("ready");
      }
    } catch (error) {
      acquired.splice(0).forEach(releaseLoaded);
      teardownBuilt();
      diagnostics = describe(error);
      if (!disposed && generation === loadGeneration) setState("error", diagnostics.message);
    } finally {
      if (cancelLoading === cancel) cancelLoading = null;
    }
  }

  /** All native state is recomputed from absolute scene time, including when paused/seeking. */
  function evaluate(time, playing = state === "playing") {
    let currentEntry;
    try {
      const prepared = new Set(mediaPreloadIds(instances.filter(entry => entry.kind === "audio" || entry.kind === "video").map(entry => entry.inst), time, duration, core?.looping ?? sceneLoop));
      const camera = getListenerCamera?.();
      if (camera) {
        // Include both the AR placement and animated parent groups in source positions.
        root.updateWorldMatrix(true, true);
        camera.getWorldPosition(listener.position);
        camera.getWorldDirection(listener.forward);
        listener.up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
      }
      for (const entry of instances) {
        currentEntry = entry;
        const presentation = samplePresentation(entry.inst, time, duration);
        entry.instanceRoot.visible = presentation.visible;
        applyOpacity(entry.materials, presentation.opacity);
        if (camera && entry.inst.media?.spatial?.enabled) {
          entry.worldPosition.setFromMatrixPosition(entry.instanceRoot.matrixWorld);
          const spatial = sampleSpatialAudio(entry.inst.media.spatial, entry.worldPosition, listener);
          entry.surface?.sync(time, playing, duration, prepared.has(entry.id), spatial, transportRevision);
        } else entry.surface?.sync(time, playing, duration, prepared.has(entry.id), undefined, transportRevision);
        if (disposed || state === "error") return false;
      }
      for (const animation of animated) {
        const clip = clipTime(time - animation.startSeconds, animation.clipDuration, animation.loop);
        if (clip === animation.lastClip) continue;
        animation.lastClip = clip; animation.action.time = clip; animation.mixer.update(0);
      }
      return true;
    } catch (error) {
      failRuntime(tagError(error, { kind: currentEntry?.surface ? "media" : "resource", instanceId: currentEntry?.id, alias: currentEntry?.alias }));
      return false;
    }
  }
  function startCore() {
    core.play(sceneLoop);
    if (evaluate(t, true)) setState("playing");
  }
  function play() {
    if (!core) return;
    if (state === "ready" || state === "paused") startCore();
  }
  function pause() {
    if (state !== "playing" || !core) return;
    core.pause();
    if (evaluate(t, false)) setState("paused");
  }
  function seek(seconds) {
    if (!core || !Number.isFinite(seconds) || !["ready", "playing", "paused", "ended"].includes(state)) return;
    const wasPlaying = state === "playing";
    transportRevision++; core.seek(seconds); t = core.time;
    const ended = !sceneLoop && duration !== null && t >= duration;
    if (ended) core.pause();
    else if (wasPlaying) { core.play(sceneLoop); t = core.time; }
    if (!evaluate(t, wasPlaying && !ended)) return;
    const next = ended ? "ended" : wasPlaying ? "playing" : "paused";
    if (state !== next) setState(next);
  }
  function restart() {
    if (!core || !["ready", "playing", "paused", "ended"].includes(state)) return;
    transportRevision++; core.seek(0); t = 0; startCore();
  }
  function update(dt) {
    if (!core || !["ready", "playing", "paused", "ended"].includes(state) || dt < 0 || !Number.isFinite(dt)) return;
    const playing = state === "playing";
    if (playing && dt > 0) {
      // A long frame can cross one or more complete loops without time decreasing.
      if (core.looping && duration !== null && t + dt >= duration) transportRevision++;
      core.advance(dt); t = core.time;
    }
    const ended = !sceneLoop && duration !== null && t >= duration;
    // The listener can move while the scene clock is paused or on a zero-delta
    // camera frame. Refresh gain without advancing time or resuming sound.
    if (evaluate(t, playing && !ended) && ended && state !== "ended") setState("ended");
  }
  function dispose() {
    if (disposed) return;
    disposed = true; loadGeneration++; cancelLoading?.(); teardownBuilt();
    setState("disposed");
  }
  return player;
}
