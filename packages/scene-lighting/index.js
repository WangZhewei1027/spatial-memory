import { AmbientLight, DirectionalLight, FramebufferTexture, Group, LinearFilter, Mesh, NoToneMapping, PlaneGeometry, Quaternion, RGBFormat, ShaderMaterial, SRGBColorSpace, Vector2, Vector3 } from 'three';
import { DEFAULT_SCENE_LIGHTING } from './config.js';
import { createStudioEnvironment } from './studio.js';
export { DEFAULT_SCENE_LIGHTING, lightingIssues } from './config.js';
export { createTextTexture } from './text.js';

/**
 * Glass samples an off-screen copy of the opaque scene, which knows nothing about
 * camera pixels the host drew outside Three. Hand it those pixels as a backdrop.
 */
function createBackdrop(renderer) {
  const size = new Vector2(), material = new ShaderMaterial({
    uniforms: { map: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: `uniform sampler2D map; varying vec2 vUv;
      void main() { gl_FragColor = vec4(sRGBTransferEOTF(texture2D(map, vUv)).rgb, 1.);
      #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.name = 'scene-backdrop'; mesh.frustumCulled = false; mesh.renderOrder = -Infinity; mesh.raycast = () => {};
  // The visible framebuffer already holds these pixels; only glass needs the copy.
  mesh.onBeforeRender = () => { material.colorWrite = renderer.getRenderTarget() !== null; };
  let texture;
  return { mesh, capture() {
    renderer.getDrawingBufferSize(size);
    if (texture?.image.width !== size.x || texture?.image.height !== size.y) {
      texture?.dispose();
      texture = new FramebufferTexture(size.x, size.y);
      // Copying an opaque canvas into an RGBA texture is an invalid GL operation, and
      // Three leaves 8-bit RGB unsized, which immutable storage rejects.
      texture.format = RGBFormat; texture.internalFormat = 'RGB8'; texture.minFilter = texture.magFilter = LinearFilter;
      material.uniforms.map.value = texture;
    }
    renderer.copyFramebufferToTexture(texture);
  }, dispose() { mesh.removeFromParent(); mesh.geometry.dispose(); material.dispose(); texture?.dispose(); } };
}

const glassRoots = new WeakMap();
/** Materials are fixed once a root is mounted, so one traversal per root is enough. */
function hasGlass(root) {
  if (!glassRoots.has(root)) {
    let glass = false;
    root.traverse(({ material }) => { for (const item of [].concat(material ?? [])) glass ||= item.transmission > 0; });
    glassRoots.set(root, glass);
  }
  return glassRoots.get(root);
}

/** One owned environment texture per renderer; never replace a model's own materials. */
export function createSceneLighting(renderer, scene) {
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = false;
  const root = new Group(); root.name = 'scene-lighting';
  const ambient = new AmbientLight(), sun = new DirectionalLight();
  root.add(ambient, sun, sun.target); scene.add(root);
  const quaternion = new Quaternion(), environmentQuaternion = new Quaternion(), up = new Vector3(0, 1, 0), direction = new Vector3(), origin = new Vector3();
  let environment, backdrop, disposed = false;
  function apply(settings = DEFAULT_SCENE_LIGHTING, placement) {
    if (disposed) return;
    ambient.color.set(settings.ambientColor); ambient.intensity = settings.ambientIntensity;
    sun.color.set(settings.directionalColor); sun.intensity = settings.directionalIntensity;
    const azimuth = settings.azimuth * Math.PI / 180, elevation = settings.elevation * Math.PI / 180;
    direction.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
    quaternion.identity(); origin.set(0, 0, 0);
    if (placement) { placement.getWorldQuaternion(quaternion); placement.getWorldPosition(origin); }
    sun.position.copy(direction.applyQuaternion(quaternion).multiplyScalar(10).add(origin));
    sun.target.position.copy(origin);
    if (settings.environment === 'studio') environment ??= createStudioEnvironment();
    scene.environment = settings.environment === 'studio' ? environment : null;
    scene.environmentIntensity = settings.environmentIntensity;
    environmentQuaternion.setFromAxisAngle(up, settings.environmentRotation * Math.PI / 180).premultiply(quaternion).invert();
    scene.environmentRotation.setFromQuaternion(environmentQuaternion);
    // r183 negates each Euler component when building the lookup matrix. Supply
    // the inverse lookup explicitly so combined pitch/yaw/roll stays scene-local.
    scene.environmentRotation.x *= -1; scene.environmentRotation.y *= -1; scene.environmentRotation.z *= -1;
    root.updateMatrixWorld(true);
  }
  /** Render glass over pixels already in the framebuffer, keeping them visible through it. */
  function renderGlass(camera) {
    backdrop ??= createBackdrop(renderer); backdrop.capture(); scene.add(backdrop.mesh);
    try { renderer.render(scene, camera); }
    finally { backdrop.mesh.removeFromParent(); }
  }
  return { root, ambient, sun, apply, renderGlass, dispose() {
    if (disposed) return; disposed = true;
    if (scene.environment === environment) scene.environment = null;
    root.removeFromParent(); environment?.dispose(); backdrop?.dispose(); sun.dispose(); ambient.dispose();
  } };
}

/** AR shares a framebuffer/depth buffer, but each placed Scene owns its lighting.
 * Visibility is restored even when rendering fails. Camera pixels are drawn by the host.
 */
export function renderSceneContent(renderer, scene, camera, content, lighting) {
  const children = content.children.map(root => ({ root, visible: root.visible }));
  const scenes = children.filter(({ root, visible }) => visible && root.userData.sceneLighting);
  const draw = roots => { if (roots.some(({ root }) => hasGlass(root))) lighting.renderGlass(camera); else renderer.render(scene, camera); };
  if (!scenes.length) { lighting.apply(); draw(children.filter(({ visible }) => visible)); return; }
  const autoClear = renderer.autoClear;
  renderer.autoClear = false;
  try {
    for (const { root } of scenes) root.visible = false;
    const regular = children.filter(({ root, visible }) => visible && !root.userData.sceneLighting);
    if (regular.length) { lighting.apply(); draw(regular); }
    for (const { root } of children) root.visible = false;
    // Far-to-near improves compositing of independent translucent performances.
    scene.updateMatrixWorld(true);
    const position = camera.getWorldPosition(new Vector3()), scratch = new Vector3();
    scenes.sort((a, b) => b.root.getWorldPosition(scratch).distanceToSquared(position) - a.root.getWorldPosition(scratch).distanceToSquared(position));
    for (const item of scenes) {
      const { root } = item;
      root.visible = true; lighting.apply(root.userData.sceneLighting, root);
      draw([item]); root.visible = false;
    }
  } finally {
    for (const { root, visible } of children) root.visible = visible;
    renderer.autoClear = autoClear; lighting.apply();
  }
}
