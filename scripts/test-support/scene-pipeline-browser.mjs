/**
 * Renders one scene through the real editor adapter and the real mini-program player on
 * the same GPU. Only platform file and image APIs are replaced, by browser equivalents.
 */
import * as Web from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { createSceneCore } from '@spatial-memory/scene-core';
import { Editor } from '../../vendor/three-editor';
import { EditorModels } from '../../app/manage/scenes/components/three-editor/models';
import { createSceneLighting } from '../../packages/scene-lighting';
import Mini from '../../../spatial-memory-mini-program/miniprogram/lib/three-runtime/runtime';
import { RenderLayers } from '../../../spatial-memory-mini-program/miniprogram/lib/three-runtime/render-layers';
import { ModelCache } from '../../../spatial-memory-mini-program/miniprogram/lib/three-runtime/resources';
import { createCompositionPlayer } from '../../../spatial-memory-mini-program/miniprogram/lib/scene-runtime/composition';

const WIDTH = 270, HEIGHT = 480, BACKGROUND = 0xaaaaaa;
const files = new Map();
let sequence = 0;
Object.assign(globalThis, { wx: {
  env: { USER_DATA_PATH: 'user' },
  getFileSystemManager: () => ({
    unlink: ({ filePath }) => files.delete(filePath),
    writeFile: ({ filePath, data, success }) => { files.set(filePath, data); queueMicrotask(success); },
    readFile: ({ filePath, success, fail }) => {
      if (files.has(filePath)) success({ data: files.get(filePath) });
      else fetch(filePath).then(response => response.arrayBuffer()).then(data => success({ data }), fail);
    },
  }),
  downloadFile: ({ url, success, fail }) => {
    fetch(url).then(response => response.arrayBuffer()).then(bytes => { const tempFilePath = `temporary/${sequence++}`; files.set(tempFilePath, bytes); success({ statusCode: 200, tempFilePath }); }, fail);
  },
  createOffscreenCanvas: ({ width, height }) => Object.assign(document.createElement('canvas'), { width, height }),
} });
const nativeSource = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
function createImage() {
  const image = new Image();
  Object.defineProperty(image, 'src', { set(path) { nativeSource.set.call(image, files.has(path) ? URL.createObjectURL(new Blob([files.get(path)])) : path); } });
  return image;
}

/** Material families found in published team models, exported through a real GLB. */
async function materialModel(name) {
  const texture = draw => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 128 });
    draw(canvas.getContext('2d'));
    const result = new Web.CanvasTexture(canvas); result.colorSpace = Web.SRGBColorSpace; return result;
  };
  const cutout = () => texture(context => { context.fillStyle = 'rgba(40,160,80,.55)'; context.arc(64, 64, 56, 0, 7); context.fill(); });
  const materials = {
    textured: () => new Web.MeshStandardMaterial({ map: texture(context => { for (let i = 0; i < 64; i++) { context.fillStyle = (i + (i >> 3)) % 2 ? '#c84030' : '#f0e0b0'; context.fillRect((i % 8) * 16, (i >> 3) * 16, 16, 16); } }) }),
    blend: () => new Web.MeshStandardMaterial({ map: cutout(), transparent: true, side: Web.DoubleSide }),
    metal: () => new Web.MeshStandardMaterial({ metalness: 1, roughness: .1 }),
    unlit: () => new Web.MeshBasicMaterial({ color: 0x6699cc }),
    clearcoat: () => new Web.MeshPhysicalMaterial({ color: 0x3344aa, clearcoat: 1, roughness: .6 }),
    glass: () => new Web.MeshPhysicalMaterial({ transmission: 1, roughness: .05, thickness: .2 }),
  };
  const root = new Web.Group(), box = new Web.BoxGeometry(), mesh = new Web.Mesh(box, materials[name]());
  mesh.rotation.y = .6; root.add(mesh);
  if (name === 'glass') { const behind = new Web.Mesh(box, new Web.MeshStandardMaterial({ color: 0xcc3333 })); behind.scale.setScalar(.35); behind.position.set(.3, 0, -1); root.add(behind); }
  return URL.createObjectURL(new Blob([await new GLTFExporter().parseAsync(root, { binary: true })]));
}

function pixels(renderer) {
  const gl = renderer.getContext(), data = new Uint8Array(WIDTH * HEIGHT * 4);
  gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return data;
}

async function editorPixels(content, resources, position) {
  const renderer = new Web.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setSize(WIDTH, HEIGHT, false); renderer.setClearColor(BACKGROUND);
  const editor = new Editor({ config: { getKey: () => 'en', setKey() {} }, history: { execute() {}, clear() {} } });
  const session = createSceneCore({ content });
  let models, remaining = content.instances.length;
  await new Promise((resolve, reject) => {
    const props = { session, instances: content.instances, groups: [], preview: true, language: 'en', onClips() {},
      resolveUrl: instance => resources[instance.asset]?.url, resolveResource: instance => resources[instance.asset],
      onError: message => reject(new Error(message)) };
    models = new EditorModels(editor, () => props, () => false, () => { if (!--remaining) resolve(); });
    models.sync();
  });
  const lighting = createSceneLighting(renderer, editor.scene); lighting.apply(content.lighting);
  const camera = new Web.PerspectiveCamera(60, WIDTH / HEIGHT, .01, 300);
  camera.position.fromArray(position); camera.lookAt(0, .5, 0);
  models.frame(); renderer.render(editor.scene, camera);
  const result = pixels(renderer);
  models.dispose(); lighting.dispose(); session.dispose(); renderer.dispose(); renderer.forceContextLoss();
  return result;
}

async function miniPixels(content, resources, position, withoutFloatTargets) {
  const { THREE } = Mini, errors = [];
  const canvas = Object.assign(document.createElement('canvas'), { createImage });
  // The same context the phone requests: opaque, with camera pixels drawn outside Three.
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (withoutFloatTargets) { const native = gl.getExtension.bind(gl); gl.getExtension = name => /color_buffer/.test(name) ? null : native(name); }
  const renderer = new THREE.WebGLRenderer({ canvas: Mini.createCanvasFacade(canvas, gl, WIDTH, HEIGHT), context: gl, alpha: false, antialias: false });
  renderer.autoClear = false; renderer.setClearColor(0x14202b, 1); renderer.setSize(WIDTH, HEIGHT, false);
  const camera = new THREE.PerspectiveCamera(60, WIDTH / HEIGHT, .01, 300);
  camera.position.fromArray(position); camera.lookAt(0, .5, 0); camera.updateMatrixWorld(true);
  const layers = new RenderLayers({ renderer, camera, onError: ({ error }) => errors.push(error.message) });
  const layer = layers.register({ id: 'scene' }); layers.start();
  const player = createCompositionPlayer({ assetId: 'parity', schemaVersion: content.lighting ? 10 : 7, content, resources }, { modelCache: new ModelCache(canvas), canvas });
  await player.load();
  if (player.state !== 'ready') throw new Error(player.diagnostics?.message);
  layer.mount(player.root, { dispose: () => player.dispose() });
  const shade = (BACKGROUND & 255) / 255;
  renderer.resetState(); gl.clearColor(shade, shade, shade, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); renderer.resetState();
  layers.render(true);
  if (gl.getError()) errors.push('WebGL error');
  if (errors.length) throw new Error(errors.join('; '));
  const result = pixels(renderer);
  layers.dispose(); renderer.dispose(); renderer.forceContextLoss();
  return result;
}

export async function comparePipelines({ name, instances, lighting, camera = [0, 1.5, 3], withoutFloatTargets }) {
  const resources = {};
  for (const { asset } of instances) if (asset) resources[asset] = { assetId: '11111111-1111-4111-8111-111111111111', name: asset, kind: 'model', url: await materialModel(asset) };
  const content = { kind: 'composition', units: 'meters', durationSeconds: 10, loop: false, ...(lighting && { lighting }), instances,
    assets: Object.fromEntries(Object.entries(resources).map(([alias, { assetId }]) => [alias, { assetId }])) };
  const editor = await editorPixels(content, resources, camera), mini = await miniPixels(content, resources, camera, withoutFloatTargets);
  let error = 0, max = 0, drawn = 0;
  editor.forEach((value, index) => { const difference = Math.abs(value - mini[index]); error += difference; max = Math.max(max, difference); if (index % 4 !== 3 && Math.abs(value - (BACKGROUND & 255)) > 4) drawn++; });
  return { name, averageError: error / editor.length, maxError: max, drawnChannels: drawn };
}
Object.assign(globalThis, { comparePipelines });
