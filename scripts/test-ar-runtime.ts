import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, type WebGLRenderer } from 'three';
import { ARRuntime, CameraSessionController, RenderLayers, applyHitMatrix, syncCamera, validMatrix, type CameraFrame, type NativeCameraSession } from '../packages/ar-runtime';

type Tick = () => void;
function engine(overrides: Partial<NativeCameraSession> = {}) {
  const log: string[] = [];
  let started: ((error?: unknown) => void) | undefined, tick: Tick | undefined;
  const camera = new PerspectiveCamera(60, 1, .01, 300);
  camera.position.set(0, 1.5, 0); camera.updateMatrixWorld(true);
  const frame: CameraFrame = {
    camera: { viewMatrix: camera.matrixWorldInverse.toArray(), getProjectionMatrix: () => camera.projectionMatrix.toArray() },
    getCameraTexture: () => ({ yTexture: {}, uvTexture: {} }), getDisplayTransform: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
  };
  const session: NativeCameraSession = {
    state: 1, version: 'v2',
    start(callback) { started = callback; }, stop() { log.push('stop'); }, destroy() { log.push('destroy'); },
    getVKFrame: () => frame, hitTest: () => [{ transform: new Object3D().matrix.toArray() }],
    requestAnimationFrame(callback) { tick = callback; return 1; }, cancelAnimationFrame() { tick = undefined; },
    on() {}, off() {}, ...overrides,
  };
  return { log, session, api: { createVKSession: () => session }, begin: (error?: unknown) => started?.(error), tick: () => tick?.() };
}
const renderer = () => ({
  autoClear: true, info: { autoReset: true, reset() {}, render: { calls: 0 }, memory: { geometries: 0, textures: 0 } }, debug: {},
  setClearColor() {}, setSize() {}, resetState() {}, clear() {}, clearDepth() {}, render() {}, dispose() {}, getRenderTarget: () => null,
}) as unknown as WebGLRenderer;
const lighting = () => ({ apply() {}, renderGlass() {}, dispose() {} }) as never;

test('a camera session paces frames, reports state and names its own engine in every message', () => {
  const states: [string, string?][] = [], frames: number[] = [];
  let now = 0;
  const native = engine();
  const controller = new CameraSessionController({
    api: native.api, gl: {}, name: 'ARKit', mode: 'slam', maxFps: 30, now: () => now,
    size: () => ({ width: 2, height: 2 }), onFrame: (_frame, timing) => { frames.push(timing.now); }, onState: (state, message) => { states.push([state, message]); },
  });
  controller.start(); native.begin();
  assert.deepEqual(states.map(([state]) => state), ['starting', 'running']);
  for (now of [0, 10, 20, 34, 40, 67]) native.tick();
  assert.deepEqual(frames, [0, 34, 67], 'thirty frames a second at most, without drifting');
  assert.equal(controller.isTracking(), true);
  assert.deepEqual(controller.hitTest(), [], 'plane hits are off unless the host asks for them');
  controller.stop();
  assert.deepEqual(native.log, ['stop', 'destroy']);
  native.tick();
  assert.equal(frames.length, 3, 'a late frame after stop is ignored');

  const failures = (api: unknown, options: Record<string, unknown> = {}, error?: unknown) => {
    const seen: (string | undefined)[] = [];
    const failing = new CameraSessionController({ api: api as never, gl: {}, name: 'ARKit', mode: 'slam', size: () => ({ width: 2, height: 2 }),
      onFrame() {}, onState: (state, message) => { if (state === 'error') seen.push(message); }, ...options });
    failing.start();
    if (api && typeof (api as { begin?: unknown }).begin === 'function') (api as { begin(error?: unknown): void }).begin(error);
    failing.stop();
    return seen.join('|');
  };
  assert.match(failures({}), /当前环境没有 ARKit/);
  const old = engine({ version: 'v1' });
  assert.match(failures({ ...old.api, begin: old.begin }), /未启用 ARKit/);
  const flat = engine({ hitTest: undefined });
  assert.match(failures({ ...flat.api, begin: flat.begin }, { planeHitTest: true }), /支持 ARKit 的真机/);
  const denied = engine();
  assert.equal(failures({ ...denied.api, begin: denied.begin }, { describeStartError: () => '请允许使用相机' }, { code: 1 }), '请允许使用相机');
  for (const message of [failures({}), failures({ ...old.api, begin: old.begin })]) assert.doesNotMatch(message, /VisionKit/);
});

test('a pose is accepted only when both matrices are finite and invertible', () => {
  const source = new PerspectiveCamera(50, 1, .01, 100);
  source.position.set(1, 2, 3); source.updateMatrixWorld(true);
  const target = new PerspectiveCamera();
  const pose = (viewMatrix: number[], projection: ArrayLike<number> = source.projectionMatrix.toArray()) => syncCamera(target, { viewMatrix, getProjectionMatrix: () => projection }, .01, 500);
  assert.equal(pose(source.matrixWorldInverse.toArray()), true);
  assert.deepEqual(target.position.toArray().map(value => +value.toFixed(6)), [1, 2, 3]);
  assert.equal(target.far, 500); assert.equal(target.matrixAutoUpdate, false);
  assert.equal(pose(new Array(16).fill(0)), false, 'a singular pose is rejected');
  assert.equal(pose(source.matrixWorldInverse.toArray(), new Array(16).fill(NaN)), false);
  assert.equal(validMatrix([1, 2, 3], 9), false);
  const object = new Object3D(), hit = new Object3D();
  hit.position.x = 2; hit.updateMatrix();
  assert.equal(applyHitMatrix(object, hit.matrix.toArray()), true);
  assert.equal(object.position.x, 2);
  assert.equal(applyHitMatrix(object, new Array(16).fill(0)), false);
});

test('layers own what they mount, isolate failures and release everything they hold', () => {
  const errors: string[] = [];
  const layers = new RenderLayers({ renderer: renderer(), camera: new PerspectiveCamera(), createLighting: lighting, drawContent() {}, onError: ({ moduleId, phase }) => { errors.push(`${moduleId}:${phase}`); } });
  const frames: number[] = [], seen: unknown[] = [];
  const world = layers.register({ id: 'world', onFrame: ({ dt }) => { frames.push(dt); }, actions: { greet: payload => { seen.push(payload); } } });
  const broken = layers.register({ id: 'broken', order: 1, onFrame() { throw new Error('boom'); } });
  assert.throws(() => layers.register({ id: 'world' }), /Duplicate/);
  assert.throws(() => layers.register({ id: 'overlay', space: 'view' }), /Invalid render policy/, 'a screen-fixed layer must not share depth with the world');
  const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  let disposed = 0; mesh.geometry.addEventListener('dispose', () => { disposed++; });
  assert.equal(world.mount(mesh), false, 'nothing is mounted before the session runs');
  assert.equal(disposed, 1, 'a node that cannot be mounted is released at once');
  layers.start();
  const node = new Group(), stale = world.capture();
  assert.equal(world.mount(node), true);
  assert.throws(() => broken.mount(node), /already owned by world/);
  assert.equal(layers.dispatch('world', 'greet', 1), true); assert.equal(layers.dispatch('world', 'toString'), false);
  layers.update(1000, true); layers.update(1500, true);
  assert.deepEqual(frames, [0, .5]);
  assert.deepEqual(errors, ['broken:onFrame']); assert.equal(broken.enabled, false, 'a failing layer is switched off; the others keep running');
  layers.update(2000, false);
  assert.equal(frames.length, 2, 'world layers wait while tracking is lost');
  world.clear();
  assert.equal(stale(), false, 'work started before a reset must not mount afterwards');
  assert.equal(world.root.children.length, 0);
  assert.equal(layers.farPlane(), 300);
  layers.dispose();
  assert.throws(() => layers.register({ id: 'late' }), /disposed/);
  assert.deepEqual(seen, [1]);
});

test('the runtime waits for a valid pose, then ticks the host and its layers', () => {
  const native = engine();
  const states: string[] = [], ticks: number[] = [];
  let ready = 0, drawable = true;
  const canvas = { width: 300, height: 600, getContext: () => ({}) };
  // The session reads the clock it finds when it is created.
  const clock = Date.now; let now = clock();
  Date.now = () => now;
  try {
  const runtime = new ARRuntime(canvas, {
    width: 300, height: 600, camera: { api: native.api, name: '8th Wall' },
    platform: { probe() {}, createRenderer: renderer, createBackground: () => ({ draw: () => drawable, dispose() {} }) },
    onReady: () => { ready++; }, onTick: dt => { ticks.push(dt); }, onState: state => { states.push(state); },
  });
  const layer = runtime.layers.register({ id: 'content' });
  runtime.start(); native.begin();
  native.session.state = 0; native.tick();
  assert.equal(ready, 0); assert.equal(states.at(-1), 'tracking');
  native.session.state = 1;
    now += 100; native.tick(); now += 100; native.tick();
    assert.equal(ready, 1); assert.deepEqual(states.slice(-1), ['trackingready']);
    assert.deepEqual(ticks, [0, .1]);
    assert.equal(layer.active, true);
    drawable = false; now += 11_000;
    native.tick();
    assert.equal(states.at(-1), 'error', 'a camera that stops delivering pictures ends the session with a message');
    assert.equal(runtime.ready, false);
    runtime.dispose();
  } finally { Date.now = clock; }
});
