import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnimationClip, AnimationMixer, Bone, BoxGeometry, Box3, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Skeleton, SkinnedMesh, Texture, Vector3 } from 'three';
import { ModelCache, applyOpacity, disposeTree, groundOffset, groundPivot, isolateMaterials, sceneFarPlane, selectClip, startClip, updateCameraClipping } from '../packages/scene-player';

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
