import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, type WebGLRenderer } from 'three';
import { ARRuntime, CameraSessionController, RenderLayers, ViewportFrameReader, applyHitMatrix, syncCamera, validMatrix, type CameraFrame, type NativeCameraSession } from '../packages/ar-runtime';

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

// Two one-pixel rows in GL order. A rejected GL command can leave its destination untouched.
function viewport(asyncRead: boolean) {
  const screen = new Uint8Array(8), target = new Uint8Array(8);
  let read: Uint8Array = screen, draw: Uint8Array = screen, pack: Uint8Array | null = null;
  const gl = {
    FRAMEBUFFER: 1, READ_FRAMEBUFFER: 2, DRAW_FRAMEBUFFER: 3, FRAMEBUFFER_COMPLETE: 4, ALREADY_SIGNALED: 5,
    skipBlit: false, skipPack: false, syncReads: 0,
    frame(top: number) { screen.set([top + 1, 0, 0, 255, top, 0, 0, 255]); },
    createFramebuffer: () => target, createRenderbuffer: () => ({}),
    bindRenderbuffer() {}, renderbufferStorage() {}, framebufferRenderbuffer() {}, checkFramebufferStatus: () => 4,
    bindFramebuffer(mode: number, fb: Uint8Array | null) {
      if (mode !== this.DRAW_FRAMEBUFFER) read = fb ?? screen;
      if (mode !== this.READ_FRAMEBUFFER) draw = fb ?? screen;
    },
    clearBufferfv: asyncRead ? (_buffer: number, _index: number, rgba: Float32Array) => draw.fill(rgba[3] * 255) : undefined,
    clearColor(...rgba: number[]) { assert.deepEqual(rgba, [0, 0, 0, 0]); },
    clear() { draw.fill(0); },
    blitFramebuffer(...coords: number[]) {
      assert.deepEqual(coords.slice(0, 8), [0, 0, 1, 2, 0, 2, 1, 0]);
      if (this.skipBlit) return;
      draw.set(read.subarray(4)); draw.set(read.subarray(0, 4), 4);
    },
    createBuffer: () => new Uint8Array(8),
    bindBuffer(_mode: number, bytes: Uint8Array | null) { pack = bytes; },
    bufferData() { pack!.fill(0); },
    bufferSubData(_mode: number, offset: number, bytes: Uint8Array) { pack!.set(bytes, offset); },
    readPixels(_x: number, _y: number, _w: number, _h: number, _format: number, _type: number, to: Uint8Array | 0) {
      if (to === 0) { if (!this.skipPack) pack!.set(read); }
      else { assert.equal(pack, null); this.syncReads++; to.set(read); }
    },
    fenceSync: () => ({}), flush() {}, deleteSync() {}, clientWaitSync: () => 5,
    getBufferSubData: asyncRead ? (_mode: number, _offset: number, bytes: Uint8Array) => bytes.set(pack!) : undefined,
    restored() { assert.equal(read, screen); assert.equal(draw, screen); assert.equal(pack, null); },
  };
  return { gl, reader: new ViewportFrameReader(gl) };
}

test('a failed async read recovers the submitted camera frame even after the screen changes', () => {
  const { reader, gl } = viewport(true);
  gl.frame(11);
  assert.equal(reader.begin(1, 2), null);
  assert.deepEqual([...new Uint8Array(reader.poll()!)], [11, 0, 0, 255, 12, 0, 0, 255]);
  assert.equal(gl.syncReads, 0);
  gl.frame(21);
  gl.skipPack = true;
  assert.equal(reader.begin(1, 2), null);
  gl.restored();
  gl.frame(31);
  assert.deepEqual([...new Uint8Array(reader.poll()!)], [21, 0, 0, 255, 22, 0, 0, 255]);
  assert.equal(gl.syncReads, 1);
  gl.restored();
});

test('a silent viewport blit failure cannot submit the previous picture with a new pose', () => {
  for (const asyncRead of [false, true]) {
    const { reader, gl } = viewport(asyncRead);
    const read = () => reader.begin(1, 2) ?? reader.poll();
    gl.frame(11);
    assert.equal(new Uint8Array(read()!)[0], 11);
    gl.frame(21);
    gl.skipBlit = true;
    assert.throws(read, /无法读取/);
    gl.restored();
  }
});

test('SLAM requests forced v2 even when the capability check would reject it', () => {
  const native = engine({ version: undefined });
  const states: string[] = [];
  let requested: unknown;
  const api = {
    isVKSupport: () => false,
    createVKSession(config: unknown) {
      requested = config;
      return native.session;
    },
  };
  const controller = new CameraSessionController({
    api, gl: {}, mode: 'slam', size: () => ({ width: 2, height: 2 }),
    onFrame() {}, onState: state => states.push(state),
  });
  controller.start();
  assert.deepEqual(requested, { version: 'v2', track: { plane: { mode: 1, force: true } }, gl: {} });
  assert.deepEqual(states, ['starting']);
  native.session.version = 'v2';
  native.begin();
  assert.equal(controller.running, true);
  controller.stop();
});

test('a v2 rejection releases the camera before a single v1 retry and ignores late callbacks', () => {
  const first = engine(), second = engine({ version: 'v1' });
  const states: string[] = [], attempts: unknown[] = [];
  const controller = new CameraSessionController({
    api: { createVKSession(config) {
      attempts.push({ version: config.version, track: config.track, released: [...first.log] });
      return config.version === 'v2' ? first.session : second.session;
    } },
    gl: {}, mode: 'slam', shouldRetryV1: error => error === 'unsupported',
    size: () => ({ width: 2, height: 2 }), onFrame() {}, onState: state => states.push(state),
  });
  controller.start();
  first.begin('unsupported');
  first.begin();
  assert.equal(controller.running, false);
  second.begin();
  first.begin('unsupported');
  assert.equal(controller.version, 'v1');
  assert.equal(controller.running, true);
  assert.equal(states.includes('error'), false);
  assert.deepEqual(attempts, [
    { version: 'v2', track: { plane: { mode: 1, force: true } }, released: [] },
    { version: 'v1', track: { plane: { mode: 1 } }, released: ['stop', 'destroy'] },
  ]);
  controller.stop();
  assert.deepEqual(second.log, ['stop', 'destroy']);
});

test('a native downgrade keeps camera frames flowing but waits for a single plane before placement', () => {
  let now = 0, hits = 0, frames = 0;
  const native = engine({ version: 'v1', hitTest(x, y) {
    assert.deepEqual([x, y], [.5, .5]);
    return ++hits === 1 ? [] : [{ transform: new Object3D().matrix.toArray() }];
  } });
  const controller = new CameraSessionController({
    api: native.api, gl: {}, mode: 'slam', shouldRetryV1: () => true, now: () => now,
    size: () => ({ width: 2, height: 2 }), onFrame() { frames++; }, onState() {},
  });
  controller.start(); native.begin(); native.tick();
  assert.equal(controller.isTracking(), false);
  assert.match(controller.trackingHint!, /地面/);
  native.session.state = 3;
  now = 300; native.tick();
  assert.equal(controller.isTracking(), false, 'a hit alone cannot replace tracking');
  native.session.state = 1;
  now = 600; native.tick();
  assert.equal(controller.isTracking(), true);
  assert.equal(frames, 3);
  assert.equal(hits, 2, 'the reference plane remains fixed');
  assert.deepEqual(native.log, [], 'the SDK already chose v1');
  controller.stop();
});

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
