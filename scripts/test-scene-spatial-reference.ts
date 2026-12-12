import assert from 'node:assert/strict';
import test from 'node:test';
import { AxesHelper, Box3, BufferGeometry, LineSegments, Material, Mesh, PerspectiveCamera, Raycaster, Sprite, Texture, Vector2, Vector3 } from 'three';
import { configurePreviewCamera, createSpatialReference, DEFAULT_SCENE_CAMERA, enterDenseMap, sceneCameraSettings, sceneViewerPosition } from '../app/manage/scenes/components/three-editor/spatial-reference';
import { CanvasFixture } from './test-support/performance-hosts';
import { fromDocument, toDocument } from '../app/manage/lib/scene-document';

const near = (actual: number, expected: number, label: string) => assert.ok(Math.abs(actual - expected) < 1e-7, `${label}: ${actual} != ${expected}`);
const vectorNear = (actual: Vector3, expected: number[], label: string) => actual.toArray().forEach((value, index) => near(value, expected[index], `${label}[${index}]`));

test('saved viewer position survives editor serialization and reconstructs the same camera', () => {
  const definition = fromDocument({ schemaVersion: 6, content: { kind: 'composition', units: 'meters', durationSeconds: 12, loop: false, assets: {}, instances: [], viewerPosition: [3, 1.8, 4] } });
  const settings = sceneCameraSettings(definition.content.viewerPosition, { pitch: 15, fov: 75 });
  near(settings.distance, 5, 'saved horizontal distance'); near(settings.height, 1.8, 'saved eye height');
  const saved = toDocument(definition);
  assert.deepEqual(saved.content.viewerPosition, [3, 1.8, 4]);
  assert.deepEqual(fromDocument(saved).content.viewerPosition, [3, 1.8, 4]);
  vectorNear(new Vector3().fromArray(sceneViewerPosition(settings)), [3, 1.8, 4], 'position roundtrip');
  const camera = new PerspectiveCamera(); configurePreviewCamera(camera, sceneCameraSettings(saved.content.viewerPosition));
  vectorNear(camera.position, [3, 1.8, 4], 'reopened camera');
  assert.ok(!('pitch' in saved.content) && !('fov' in saved.content), 'preview lens settings do not change mobile camera hardware');
});

test('QR and map cameras match horizontal mini-program placement without scaling the scene', () => {
  const camera = new PerspectiveCamera();
  configurePreviewCamera(camera, DEFAULT_SCENE_CAMERA, 9 / 16);
  vectorNear(camera.position, [0, 1.5, 2], 'QR camera');
  vectorNear(camera.getWorldDirection(new Vector3()), [0, 0, -1], 'QR direction');
  const origin = new Vector3().project(camera);
  near(origin.x, 0, 'QR origin centered horizontally');
  near(new Vector3(0, 1.5, 0).project(camera).y, 0, 'eye-height content is centered');
  near(camera.aspect, 9 / 16, 'portrait aspect');
  near(camera.fov, 60, 'default vertical field of view');

  // A one-metre segment two metres away occupies sqrt(3)/4 of a 60° viewport.
  const floor = new Vector3(0, 0, 0).project(camera), top = new Vector3(0, 1, 0).project(camera);
  near((top.y - floor.y) / 2, Math.sqrt(3) / 4, 'projected one-metre height');
  configurePreviewCamera(camera, { ...DEFAULT_SCENE_CAMERA, distance: 4 }, 9 / 16);
  near((new Vector3(0, 1, 0).project(camera).y - new Vector3().project(camera).y) / 2, Math.sqrt(3) / 8, 'doubling distance halves apparent height');

  configurePreviewCamera(camera, DEFAULT_SCENE_CAMERA, 9 / 16);
  vectorNear(camera.position, [0, 1.5, 2], 'map camera');
  vectorNear(camera.getWorldDirection(new Vector3()), [0, 0, -1], 'map remains horizontal');
  near(new Vector3(0, 1.5, 0).project(camera).y, 0, 'camera-height content at center');
  assert.ok(new Vector3().project(camera).y < -1, 'ground origin can be below the portrait frame; do not silently tilt to fit it');
});

test('camera controls orbit in metres, preserve height and independently adjust pitch and lens', () => {
  const camera = new PerspectiveCamera();
  const original = { ...DEFAULT_SCENE_CAMERA, distance: 3, height: 1.25, yaw: 90, pitch: 0, fov: 75 };
  const settings = Object.freeze({ ...original });
  configurePreviewCamera(camera, settings, 9 / 16);
  near(Math.hypot(camera.position.x, camera.position.z), 3, 'horizontal orbit radius');
  near(camera.position.y, 1.25, 'camera height');
  near(new Vector3(0, 1.25, 0).project(camera).x, 0, 'orbit still faces scene center horizontally');
  near(new Vector3(0, 1.25, 0).project(camera).y, 0, 'orbit retains horizontal eye line');
  near(camera.fov, 75, 'lens adjustment');
  near(camera.aspect, 9 / 16, 'portrait aspect survives adjustment');
  const originalPosition = camera.position.clone();
  configurePreviewCamera(camera, { ...settings, pitch: 30 }, 16 / 9);
  near(camera.position.distanceTo(originalPosition), 0, 'pitch does not move camera');
  near(camera.getWorldDirection(new Vector3()).y, 0.5, 'positive pitch looks upward');
  near(camera.aspect, 16 / 9, 'projection updates on viewport resize');
  assert.deepEqual(settings, original, 'camera settings are input only');
});

test('spatial helpers have one-metre grid cells and axes, cannot be picked, and release their resources', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement(tag: string) { assert.equal(tag, 'canvas'); return new CanvasFixture(); },
  } });
  const reference = createSpatialReference();
  try {
    reference.update(DEFAULT_SCENE_CAMERA, 'zh');
    reference.root.updateMatrixWorld(true);
    const vertices = reference.grid.geometry.getAttribute('position');
    const xLines = new Set<number>(), zLines = new Set<number>();
    for (let index = 0; index < vertices.count; index += 2) {
      const start = new Vector3().fromBufferAttribute(vertices, index).applyMatrix4(reference.grid.matrixWorld);
      const end = new Vector3().fromBufferAttribute(vertices, index + 1).applyMatrix4(reference.grid.matrixWorld);
      near(start.y, 0, 'grid plane'); near(end.y, 0, 'grid plane');
      if (start.x === end.x) xLines.add(start.x);
      if (start.z === end.z) zLines.add(start.z);
    }
    for (const positions of [xLines, zLines]) {
      const sorted = [...positions].sort((left, right) => left - right);
      assert.ok(sorted.length > 2, 'grid supplies multiple measurable cells');
      for (let index = 1; index < sorted.length; index++) near(sorted[index] - sorted[index - 1], 1, 'adjacent grid lines are one metre apart');
    }
    const axes = reference.origin.children.find(node => node instanceof AxesHelper);
    assert.ok(axes instanceof AxesHelper, 'origin exposes the three spatial axes');
    const axisVertices = axes.geometry.getAttribute('position');
    for (let index = 0; index < axisVertices.count; index += 2) {
      const start = new Vector3().fromBufferAttribute(axisVertices, index).applyMatrix4(axes.matrixWorld);
      const end = new Vector3().fromBufferAttribute(axisVertices, index + 1).applyMatrix4(axes.matrixWorld);
      vectorNear(start, [0, 0, 0], 'axis starts at scene origin');
      near(start.distanceTo(end), 1, 'axis is one metre long');
    }
    const camera = new PerspectiveCamera();
    configurePreviewCamera(camera, DEFAULT_SCENE_CAMERA, 9 / 16);
    const raycaster = new Raycaster();
    raycaster.setFromCamera(new Vector2(0, 0), camera);
    assert.deepEqual(raycaster.intersectObject(reference.root, true), [], 'helpers do not intercept scene selection');
    reference.update(DEFAULT_SCENE_CAMERA, 'en');
    vectorNear(reference.camera.position, [0, 1.5, 2], 'helper follows virtual camera');

    const labels: Sprite[] = [];
    reference.root.traverse(node => { if (node instanceof Sprite) labels.push(node); });
    assert.equal(labels.length, 5, 'origin, camera and three axis labels share one switch');
    const labelMaps = labels.map(node => node.material.map);
    reference.setLabelsVisible(false);
    reference.update(DEFAULT_SCENE_CAMERA, 'zh'); reference.resizeLabels(600, 60);
    assert.ok(labels.every(node => !node.visible), 'camera, language and viewport updates keep labels hidden');
    assert.ok(reference.grid.visible && reference.origin.visible && reference.camera.visible && axes.visible, 'the label switch preserves grid and spatial guides');
    reference.grid.visible = false; reference.setLabelsVisible(true);
    assert.ok(labels.every(node => node.visible), 'all labels return together');
    assert.equal(reference.grid.visible, false, 'label and grid visibility remain independent');
    assert.deepEqual(labels.map(node => node.material.map), labelMaps, 'toggling reuses the same GPU resources');

    const resources = new Set<BufferGeometry | Material | Texture>();
    reference.root.traverse(node => {
      if (node instanceof Mesh || node instanceof LineSegments) resources.add(node.geometry);
      if (node instanceof Mesh || node instanceof LineSegments || node instanceof Sprite) {
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
          resources.add(material);
          for (const value of Object.values(material)) if (value instanceof Texture) resources.add(value);
        }
      }
    });
    const disposed = new Set<BufferGeometry | Material | Texture>();
    for (const resource of resources) resource.addEventListener('dispose', () => disposed.add(resource));
    reference.dispose();
    assert.deepEqual(disposed, resources, 'all owned helper geometries, materials and label textures are released');
  } finally {
    reference.dispose();
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('dense map opens at the authored viewer with the origin centered and falls back for incompatible maps', () => {
  const bounds = new Box3(new Vector3(-8, -2, -6), new Vector3(8, 3, 6));
  const camera = new PerspectiveCamera(50, 1.5, .01, 100);
  const pivot = new Vector3(5, 6, 7);
  assert.equal(enterDenseMap(camera, pivot, bounds, DEFAULT_SCENE_CAMERA), true);
  vectorNear(camera.position, [0, 1.5, 2], 'default map entry');
  const settings = sceneCameraSettings([-2, 1.7, 3]);
  assert.equal(enterDenseMap(camera, pivot, bounds, settings), true);
  vectorNear(camera.position, [-2, 1.7, 3], 'saved map entry');
  vectorNear(pivot, [0, 0, 0], 'orbit center');
  const origin = pivot.clone().project(camera);
  near(origin.x, 0, 'origin centered horizontally'); near(origin.y, 0, 'origin centered vertically');
  assert.equal(enterDenseMap(camera, pivot, bounds, sceneCameraSettings([0, 1, 0])), false);
  assert.equal(enterDenseMap(camera, pivot, bounds, sceneCameraSettings([40, 2, 3])), false);
  assert.equal(enterDenseMap(camera, pivot, bounds.clone().translate(new Vector3(100, 0, 0)), settings), false);
  vectorNear(camera.position, [-2, 1.7, 3], 'fallback leaves camera available for full-map focus');
});

test('colored VPS samples retain calibrated meter coordinates and own only editor geometry', async () => {
  const { decodeVpsCloud, createVpsReference } = await import('../app/manage/scenes/components/three-editor/vps-cloud');
  const calibration = { origin: [2, 0, 1], up: [0, 0, 1], xAxis: [1, 0, 0], metersPerUnit: 2 } as const;
  const { parseVpsCalibration } = await import('../lib/vps/contracts');
  const c = parseVpsCalibration(calibration)!;
  const cloud = decodeVpsCloud({ positions: [2, 0, 1, 3, 1, 2], colors: [255, 0, 0, 127, 255, 0] }, c);
  assert.deepEqual([...cloud.positions], [0, 0, 0, 2, 2, -2]);
  assert.ok(cloud.colors[3] > .2 && cloud.colors[3] < .22, 'sRGB bytes converted to linear vertex color');
  assert.throws(() => decodeVpsCloud({ positions: [1, NaN, 3], colors: [0, 0, 0] }, c));
  assert.throws(() => decodeVpsCloud({ positions: [1, 2, 3], colors: [255] }, c));
  const reference = createVpsReference(cloud);
  const camera = new PerspectiveCamera(45, 1, .1, 20);
  camera.position.z = 5; camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  assert.deepEqual(reference.pick(camera, { left: 0, top: 0, width: 100, height: 100 }, 50, 50), [0, 0, 0]);
  let releases = 0;
  reference.points.material.addEventListener('dispose', () => releases++);
  reference.points.geometry.addEventListener('dispose', () => releases++);
  reference.dispose();
  assert.equal(releases, 2);
});

test('packed dense preview keeps calibrated positions, linear colors and the nearest placement sample', async () => {
  const { densePreviewCount, readDenseVpsCloud } = await import('../app/manage/scenes/components/three-editor/dense-vps-cloud');
  const { createVpsReference } = await import('../app/manage/scenes/components/three-editor/vps-cloud');
  const calibration = { origin: [2, 0, 1], up: [0, 0, 1], xAxis: [1, 0, 0], metersPerUnit: 2 } as const;
  const { parseVpsCalibration } = await import('../lib/vps/contracts');
  const c = parseVpsCalibration(calibration)!;
  const fmt = 'binary-ply-rgb-v1';
  const raw = { format: fmt, pointCount: 3 };
  const count = densePreviewCount(raw)!;
  assert.equal(densePreviewCount({ positions: [], colors: [] }), null);
  assert.throws(() => densePreviewCount({ ...raw, pointCount: 4_000_001 }));
  assert.throws(() => densePreviewCount({ ...raw, format: 'unknown' }));
  const header = new TextEncoder().encode('ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n');
  const bytes = new Uint8Array(header.length + count * 15);
  bytes.set(header);
  const view = new DataView(bytes.buffer, header.length);
  [[2, 0, 1], [2, -1, 1], [3, 1, 2]].forEach((xyz, i) => {
    xyz.forEach((v, j) => view.setFloat32(i * 15 + j * 4, v, true));
    bytes.set([0, 127, 255], header.length + i * 15 + 12);
  });
  const chunked = new Response(new ReadableStream({ start(controller) {
    for (let p = 0; p < bytes.length; p += 7) controller.enqueue(bytes.subarray(p, p + 7));
    controller.close();
  } }));
  const cloud = await readDenseVpsCloud(chunked, count, c);
  assert.equal(cloud.kind, 'dense');
  assert.deepEqual([...cloud.positions], [0, 0, 0, 0, 0, 2, 2, 2, -2]);
  const reference = createVpsReference(cloud);
  const color = reference.points.geometry.getAttribute('color');
  assert.ok(color.getY(0) > .2 && color.getY(0) < .22);
  assert.equal(color.getZ(0), 1);
  const camera = new PerspectiveCamera(45, 1, .1, 20);
  camera.position.z = 5; camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const rect = { left: 0, top: 0, width: 100, height: 100 };
  assert.deepEqual(reference.pick(camera, rect, 50, 50), [0, 0, 2]);
  assert.equal(reference.pick(camera, rect, 0, 0), null);
  reference.dispose();
  await assert.rejects(readDenseVpsCloud(new Response(bytes), 2, c));
  await assert.rejects(readDenseVpsCloud(new Response(bytes.subarray(0, bytes.length - 1)), count, c));
  const badHeader = bytes.slice();
  badHeader[0] = 0;
  await assert.rejects(readDenseVpsCloud(new Response(badHeader), count, c));
  view.setFloat32(0, NaN, true);
  await assert.rejects(readDenseVpsCloud(new Response(bytes), count, c));
});
