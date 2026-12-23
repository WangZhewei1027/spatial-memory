import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnimationClip, AnimationMixer, Bone, BoxGeometry, Box3, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Skeleton, SkinnedMesh, Texture, Vector3 } from 'three';
import { ModelCache, applyOpacity, createCompositionPlayer, createSurfaceFactory, disposeTree, groundOffset, groundPivot, isolateMaterials, layoutText, loadGLTF, sampleMediaPlayback, sceneFarPlane, selectClip, startClip, unpackGLTF, unsupportedCompression, updateCameraClipping, validateManifest } from '../packages/scene-player';
import type { CompositionState, MediaContext, SceneManifest, SceneSurface } from '../packages/scene-player';

const pause = () => new Promise(resolve => setTimeout(resolve, 0));
function counted(target: { addEventListener(type: 'dispose', listener: () => void): void }, count: { value: number }) {
  target.addEventListener('dispose', () => { count.value++; });
}
function template() {
  const scene = new Group(), geometry = new BoxGeometry(1, 2, 3), map = new Texture(), material = new MeshBasicMaterial({ map });
  scene.add(new Mesh(geometry, material));
  const disposals = { value: 0 };
  counted(geometry, disposals); counted(material, disposals); counted(map, disposals);
  return { gltf: { scene }, disposals };
}

test('a model rests with the bottom center of its bounds on the origin', () => {
  const model = new Mesh(new BoxGeometry(2, 4, 6), new MeshBasicMaterial());
  model.position.set(5, 7, -3);
  assert.deepEqual(groundOffset(model, new Vector3()).toArray(), [-5, -5, 3]);
  const pivot = groundPivot(model), bounds = new Box3().setFromObject(pivot);
  assert.equal(pivot.name, 'pivot');
  assert.deepEqual([bounds.min.y, (bounds.min.x + bounds.max.x) / 2, (bounds.min.z + bounds.max.z) / 2], [0, 0, 0]);
  assert.deepEqual(groundOffset(new Group(), new Vector3(1, 1, 1)).toArray(), [0, 0, 0], 'an empty model stays where it is');
});

test('the far plane covers the content and never drops below the host minimum', () => {
  const content = new Group(), mesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial());
  mesh.position.set(0, 0, -500); content.add(mesh);
  const camera = new PerspectiveCamera(60, 1, .01, 100);
  assert.ok(sceneFarPlane(camera, content) > 500);
  assert.equal(sceneFarPlane(camera, new Group()), 100);
  assert.equal(sceneFarPlane(camera, new Group(), 300), 300, 'a phone keeps its longer minimum');
  mesh.position.set(0, 0, -5);
  updateCameraClipping(camera, content, undefined, 300);
  assert.equal(camera.far, 300);
});

test('fading one instance leaves the cached model and its other clones untouched', () => {
  const shared = new MeshBasicMaterial({ opacity: .8 });
  const a = new Group(), b = new Group();
  a.add(new Mesh(new BoxGeometry(), shared), new Mesh(new BoxGeometry(), shared)); b.add(new Mesh(new BoxGeometry(), shared));
  const records = isolateMaterials(a);
  assert.equal(records.length, 1, 'one clone per source material');
  const own = (a.children[0] as Mesh).material as MeshBasicMaterial;
  assert.notEqual(own, shared); assert.equal((a.children[1] as Mesh).material, own);
  applyOpacity(records, .5);
  assert.deepEqual([own.opacity, own.transparent, own.depthWrite], [.4, true, false]);
  assert.deepEqual([shared.opacity, shared.transparent, shared.depthWrite], [.8, false, true]);
  assert.equal((b.children[0] as Mesh).material, shared);
  applyOpacity(records, 1);
  assert.deepEqual([own.opacity, own.transparent, own.depthWrite], [.8, false, true], 'a full fade-in restores the original material state');
});

test('a clip is chosen by index or by a unique name, and its time is set by the scene', () => {
  const walk = new AnimationClip('walk', 2, []), run = new AnimationClip('run', 1, []), again = new AnimationClip('walk', 3, []);
  assert.equal(selectClip([walk, run], { clipIndex: 1 }), run);
  assert.equal(selectClip([walk, run], { clipName: 'walk' }), walk);
  assert.equal(selectClip([walk, run, again], { clipName: 'walk' }), null, 'an ambiguous name selects nothing');
  assert.equal(selectClip([walk, run, again], { clipIndex: 2 }), again, 'an index stays exact when names repeat');
  assert.equal(selectClip([walk], { clipName: 'jump' }), null);
  assert.equal(selectClip([walk], { clipIndex: 4 }), null);
  assert.equal(selectClip([walk], null), null);
  const mixer = new AnimationMixer(new Group()), action = startClip(mixer, walk);
  action.time = 5; mixer.update(0);
  assert.equal(action.isRunning(), true);
  assert.equal(action.clampWhenFinished, true);
});

test('a clone frees its skeletons; the cache frees geometry, materials and textures once', () => {
  const { gltf, disposals } = template();
  const skinned = new SkinnedMesh(new BoxGeometry(), new MeshBasicMaterial()), skeleton = new Skeleton([new Bone()]);
  skinned.bind(skeleton); gltf.scene.add(skinned);
  const skeletons = { value: 0 }, dispose = skeleton.dispose.bind(skeleton);
  skeleton.dispose = () => { skeletons.value++; dispose(); };
  gltf.scene.userData.sharedModel = true;
  disposeTree(gltf.scene);
  assert.deepEqual([disposals.value, skeletons.value], [0, 1]);
  disposeTree(gltf.scene, { shared: true });
  assert.equal(disposals.value, 3);
  assert.doesNotThrow(() => disposeTree(null));
});

test('the cache shares one load, keeps what is in use and trims the oldest idle model', async () => {
  const loaded = new Map<string, ReturnType<typeof template>>();
  let loads = 0;
  const cache = new ModelCache({ capacity: 2, load: async url => { loads++; const item = template(); loaded.set(url, item); return item.gltf; } });
  const a = cache.acquire('a'), again = cache.acquire('a');
  assert.equal(await a.ready, await again.ready); assert.equal(loads, 1);
  a.release(); a.release(); again.release();
  assert.equal(loaded.get('a')!.disposals.value, 0, 'an unused model stays while there is room');
  const b = cache.acquire('b'); await b.ready;
  assert.equal(loaded.get('a')!.disposals.value, 0, 'two models fit');
  const c = cache.acquire('c'); await c.ready;
  assert.deepEqual(['a', 'b', 'c'].map(url => loaded.get(url)!.disposals.value), [3, 0, 0], 'the unused model makes room; models in use stay');
  b.release(); c.release();
  assert.deepEqual(['b', 'c'].map(url => loaded.get(url)!.disposals.value), [0, 0]);
  cache.dispose();
  assert.deepEqual(['b', 'c'].map(url => loaded.get(url)!.disposals.value), [3, 3]);
  assert.throws(() => cache.acquire('d'), /closed/);
});

test('a model that arrives after everyone left, or after the cache closed, is released exactly once', async () => {
  let finish!: (value: { scene: Group }) => void;
  const editor = new ModelCache({ capacity: 0, load: () => new Promise<{ scene: Group }>(resolve => { finish = resolve; }) });
  const handle = editor.acquire('late'); await pause(); handle.release();
  const first = template(); finish(first.gltf); await handle.ready;
  assert.equal(first.disposals.value, 3);
  const closing = editor.acquire('closing'); await pause(); editor.dispose();
  const second = template(); finish(second.gltf);
  await assert.rejects(closing.ready, /closed/);
  closing.release();
  assert.equal(second.disposals.value, 3);
});

test('a failed load is forgotten so the next request tries again', async () => {
  let attempts = 0;
  const cache = new ModelCache({ load: async () => { if (++attempts === 1) throw new Error('offline'); return template().gltf; } });
  const failed = cache.acquire('model');
  await assert.rejects(failed.ready, /offline/); failed.release();
  const retried = cache.acquire('model'); await retried.ready;
  assert.equal(attempts, 2);
  cache.dispose();
});

test('the cache hands each caller its own clone and counts it until released', async () => {
  const { gltf, disposals } = template();
  const cache = new ModelCache({ load: async () => ({ ...gltf, animations: [new AnimationClip('walk', 1, [])] }) });
  const a = await cache.instance('a.glb'), b = await cache.instance('a.glb');
  assert.notEqual(a.object, b.object); assert.notEqual(a.object, gltf.scene);
  assert.equal(a.object.userData.sharedModel, true);
  assert.equal(a.animations[0].name, 'walk');
  disposeTree(a.object); a.release();
  assert.equal(disposals.value, 0, 'a clone never frees what the cache shares');
  b.release();
  assert.equal(disposals.value, 3);
  cache.dispose();
  await assert.rejects(cache.instance('a.glb'));
});

function glb(json: Record<string, unknown>, binary = new Uint8Array()) {
  const text = new TextEncoder().encode(JSON.stringify(json)), jsonLength = Math.ceil(text.length / 4) * 4, binLength = Math.ceil(binary.length / 4) * 4;
  const bytes = new Uint8Array(12 + 8 + jsonLength + (binLength ? 8 + binLength : 0)).fill(0x20), view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, bytes.length, true);
  view.setUint32(12, jsonLength, true); view.setUint32(16, 0x4e4f534a, true); bytes.set(text, 20);
  if (binLength) {
    const offset = 20 + jsonLength;
    view.setUint32(offset, binLength, true); view.setUint32(offset + 4, 0x004e4942, true);
    bytes.fill(0, offset + 8); bytes.set(binary, offset + 8);
  }
  return bytes.buffer;
}
function triangle(extra: Record<string, unknown> = {}) {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  return glb({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'tri' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: positions.byteLength }], buffers: [{ byteLength: positions.byteLength }],
    ...extra,
  }, new Uint8Array(positions.buffer));
}

test('a GLB is parsed from bytes the host reads, and phone-only limits are reported', async () => {
  const bytes = triangle();
  assert.equal(unpackGLTF(bytes).json.asset && (unpackGLTF(bytes).json.asset as { version: string }).version, '2.0');
  const read: string[] = [];
  const gltf = await loadGLTF({ readBytes: async uri => { read.push(uri); return bytes; }, loadTexture: async () => new Texture() }, 'https://cdn.example/models/tri.glb');
  assert.deepEqual(read, ['https://cdn.example/models/tri.glb']);
  let meshes = 0; gltf.scene.traverse(node => { if ((node as Mesh).isMesh) meshes++; });
  assert.equal(meshes, 1);

  const draco = triangle({ extensionsRequired: ['KHR_draco_mesh_compression'], extensionsUsed: ['KHR_draco_mesh_compression'] });
  assert.deepEqual(unsupportedCompression(unpackGLTF(draco).json), ['KHR_draco_mesh_compression']);
  assert.deepEqual(unsupportedCompression(unpackGLTF(bytes).json), []);
  assert.deepEqual(unsupportedCompression({ extensionsUsed: ['EXT_meshopt_compression'] }), [], 'optional compression has an uncompressed fallback');
  await assert.rejects(loadGLTF({ readBytes: async () => draco, loadTexture: async () => new Texture() }, 'a.glb'), /KHR_draco_mesh_compression/);
  assert.throws(() => unpackGLTF(bytes.slice(0, 40)), /GLB/);
});

const cue = { id: 'voice', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
  timing: { startSeconds: 2, endSeconds: null, fadeInSeconds: 0, fadeOutSeconds: 0 },
  media: { trimStartSeconds: 1, trimEndSeconds: 4, playbackRate: 1 as const, volume: .5, muted: false, loop: false } };

test('one rule says where a media source is, whether it plays and how loud', () => {
  assert.deepEqual(sampleMediaPlayback(cue, 1, true, 20, 10), { visible: false, opacity: 0, sourceTime: 1, shouldPlay: false, volume: 0, cycle: 0 }, 'before its cue a source waits at its trim start');
  const middle = sampleMediaPlayback(cue, 3.5, true, 20, 10);
  assert.deepEqual([middle.sourceTime, middle.shouldPlay, middle.volume, middle.cycle], [2.5, true, .5, 0]);
  assert.equal(sampleMediaPlayback(cue, 3.5, false, 20, 10).shouldPlay, false, 'a paused scene pauses its media');
  const after = sampleMediaPlayback(cue, 6, true, 20, 10);
  assert.deepEqual([after.sourceTime, after.shouldPlay], [4, false], 'a trimmed source stops at its trim end');

  const looped = { ...cue, media: { ...cue.media, loop: true } };
  const second = sampleMediaPlayback(looped, 6, true, 20, 10);
  assert.deepEqual([second.sourceTime, second.shouldPlay, second.cycle], [2, true, 1], 'the scene, not the player, loops a trimmed range');

  assert.equal(sampleMediaPlayback(cue, 3, true, 20, undefined, .25).volume, .125, 'spatial gain scales the volume');
  const untrimmed = { ...cue, media: { ...cue.media, trimEndSeconds: null } };
  assert.equal(sampleMediaPlayback(untrimmed, 500, true, null).shouldPlay, true, 'an unknown length keeps playing');
  assert.equal(sampleMediaPlayback(untrimmed, 500, true, null, 10).shouldPlay, false);
  assert.equal(sampleMediaPlayback({ ...looped }, 3, true, 20, .5).shouldPlay, false, 'a file shorter than its trim start has nothing to play');
});

function manifest(instances: Record<string, unknown>[], extra: Record<string, unknown> = {}): SceneManifest {
  return { assetId: 'scene-1', schemaVersion: 8, resources: { robot: { kind: 'model', url: 'https://cdn.example/robot.glb' }, song: { kind: 'audio', url: 'https://cdn.example/song.m4a' } },
    content: { kind: 'composition', units: 'meters', loop: false, durationSeconds: 4, assets: { robot: {}, song: {} }, instances, ...extra } } as unknown as SceneManifest;
}
const placed = { position: [1, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };

test('a manifest is checked before anything is downloaded', () => {
  const valid = manifest([{ id: 'a', asset: 'robot', ...placed }]);
  assert.equal(validateManifest(valid).kindOf(valid.content.instances[0]), 'model');
  assert.throws(() => validateManifest({ ...valid, schemaVersion: 3 }), { kind: 'protocol' });
  assert.throws(() => validateManifest(manifest([{ id: 'a', asset: 'missing', ...placed }])), /url/);
  assert.throws(() => validateManifest(manifest([{ id: 'a', asset: 'robot', ...placed }, { id: 'a', asset: 'robot', ...placed }])), /重复/);
  assert.throws(() => validateManifest(manifest([{ id: 'a', asset: 'robot', ...placed, animation: { clipIndex: 0, startSeconds: 0, loop: true } }], { durationSeconds: null })), /时长/);
});

test('one scene clock drives model clips, visibility and media, and frees everything at the end', async () => {
  const model = new Group(); model.add(new Mesh(new BoxGeometry(1, 2, 1), new MeshBasicMaterial()));
  const released = { value: 0 }, synced: unknown[][] = [], states: CompositionState[] = [];
  let surfaceDisposed = 0, contextDisposed = 0;
  const context: MediaContext = { disposed: false, onDispose: () => () => {}, dispose() { contextDisposed++; } };
  const scene = manifest([
    { id: 'robot1', asset: 'robot', ...placed, animation: { clipName: 'walk', startSeconds: 1, loop: true },
      timing: { startSeconds: 1, endSeconds: null, fadeInSeconds: 0, fadeOutSeconds: 0 } },
    { id: 'song1', asset: 'song', ...placed, media: { trimStartSeconds: 0, trimEndSeconds: null, playbackRate: 1, volume: 1, muted: false, loop: false } },
  ]);
  const player = createCompositionPlayer(scene, {
    loadModel: async url => { assert.equal(url, 'https://cdn.example/robot.glb'); return { object: model, animations: [new AnimationClip('walk', 2, [])], release() { released.value++; } }; },
    createMediaContext: () => context,
    createSurface: async (instance, resource, options) => {
      assert.equal(resource?.url, 'https://cdn.example/song.m4a'); assert.equal(options?.mediaContext, context);
      const surface: SceneSurface = { object: new Group(), materials: [], audio: null, video: null, sync(...args) { synced.push(args); }, dispose() { surfaceDisposed++; } };
      return surface;
    },
    onState: state => { states.push(state); },
  });
  await player.load();
  assert.equal(player.state, 'ready'); assert.equal(player.duration, 4);
  const robot = player.root.getObjectByName('instance:robot1')!;
  assert.equal(robot.position.x, 1);
  assert.equal(robot.visible, false, 'an instance is hidden before its cue');
  assert.equal(model.parent?.name, 'pivot'); assert.equal(model.parent?.position.y, 1, 'the model rests on the instance origin');
  player.play(); player.update(1.5);
  assert.equal(player.time, 1.5); assert.equal(robot.visible, true);
  assert.deepEqual((synced.at(-1) as unknown[]).slice(0, 4), [1.5, true, 4, true], 'media follows the scene clock');
  player.pause(); player.update(1);
  assert.equal(player.time, 1.5, 'a paused scene does not advance');
  player.play(); player.update(10);
  assert.equal(player.state, 'ended'); assert.equal(player.time, 4);
  player.restart(); assert.equal(player.state, 'playing'); assert.equal(player.time, 0);
  player.dispose();
  assert.deepEqual([released.value, surfaceDisposed, contextDisposed], [1, 1, 1]);
  assert.deepEqual(states, ['loading', 'ready', 'playing', 'paused', 'playing', 'ended', 'playing', 'disposed']);
});

test('a scene that cannot be played reports why and holds nothing', async () => {
  let released = 0;
  const loadModel = async () => ({ object: new Group(), animations: [], release() { released++; } });
  const missing = createCompositionPlayer(manifest([{ id: 'a', asset: 'robot', ...placed, animation: { clipName: 'walk', startSeconds: 0, loop: true } }]), { loadModel });
  await missing.load();
  assert.equal(missing.state, 'error'); assert.equal(missing.diagnostics?.kind, 'animation'); assert.equal(missing.diagnostics?.instanceId, 'a');
  assert.equal(released, 1);
  const noSurface = createCompositionPlayer(manifest([{ id: 'song1', asset: 'song', ...placed, media: { trimStartSeconds: 0, trimEndSeconds: null, playbackRate: 1, volume: 1, muted: false, loop: false } }]), { loadModel });
  await noSurface.load();
  assert.equal(noSurface.diagnostics?.kind, 'protocol');
  const failing = createCompositionPlayer(manifest([{ id: 'a', asset: 'robot', ...placed }, { id: 'b', asset: 'robot', ...placed }]), {
    loadModel: async () => { if (released++ === 1) throw new Error('offline'); return { object: new Group(), animations: [], release() { released += 10; } }; },
  });
  await failing.load();
  assert.equal(failing.state, 'error'); assert.equal(failing.diagnostics?.message, 'offline');
  assert.equal(released, 13, 'the sibling that did load is released');
});

test('an image surface is sized from its picture and a video keeps playing when its sound fails', async () => {
  const warnings: unknown[] = [], videoSync: unknown[][] = [];
  const image = Object.assign(new Texture(), { image: { width: 400, height: 100 } });
  const factory = createSurfaceFactory({
    loadTexture: async () => image,
    createTextCanvas: () => { throw new Error('unused'); },
    createMediaContext: () => ({ disposed: false, onDispose: () => () => {}, dispose() {} }),
    createAudioPlayback: async () => { throw new Error('unused'); },
    createVideoPlayback: async () => ({ duration: 10, hasAudio: true, path: 'movie.mp4', sync(...args: unknown[]) { videoSync.push(args); }, dispose() {} }),
    createVideoSoundtrack: async () => { throw new Error('no audio track decoder'); },
  });
  const picture = await factory({ id: 'p', ...placed }, { kind: 'image', url: 'a.png' });
  const mesh = picture.object.children[0] as Mesh;
  assert.deepEqual([mesh.scale.x, mesh.scale.y, mesh.position.y], [2, .5, .25], 'a picture is 2 m wide and stands on the origin');
  picture.dispose();

  const video = await factory({ id: 'v', ...placed }, { kind: 'video', url: 'movie.mp4' }, { onWarning: error => { warnings.push(error); } });
  video.sync(1, true, 20, true);
  await pause(); await pause();
  video.sync(2, true, 20, true);
  assert.equal(warnings.length, 1, 'losing the soundtrack is a warning');
  assert.deepEqual(videoSync.at(-1), [2, true, 10]);
  video.dispose();
  await assert.rejects(factory({ id: 'x', ...placed }, { kind: 'model' as never, url: 'a.glb' }), /不支持/);
});

test('closing punctuation never starts a line of text', () => {
  const measure = (value: string) => [...value].length * 10;
  assert.deepEqual(layoutText('你好，世界', measure, 20).lines, ['你', '好，', '世界']);
  assert.deepEqual(layoutText('a\nb', measure, 100), { lines: ['a', 'b'], width: 10 });
});
