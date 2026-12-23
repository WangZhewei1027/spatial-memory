import { Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';

// The simulator drives the shared Three renderer from the canvas clock.
// It supplies a fixed viewpoint and never produces recognition pixels.
export class SimulatedCameraSession {
  constructor(canvas, onFrame, onState) {
    this.canvas = canvas;
    this.onFrame = onFrame;
    this.onState = onState;
    this.mode = 'simulated';
  }
  start() {
    this.stop();
    let lastFrame = null;
    const tick = () => {
      if (this.tick !== tick) return;
      this.raf = null;
      const now = Date.now();
      try {
        if (lastFrame === null || now - lastFrame >= 1000 / 30) {
          lastFrame = now;
          this.onFrame(now);
        }
        if (this.tick === tick) this.raf = this.canvas.requestAnimationFrame(tick);
      } catch (error) {
        this.stop();
        this.onState('error', error.message || String(error));
      }
    };
    this.tick = tick;
    this.onState('running');
    tick();
  }
  stop() {
    this.tick = null;
    if (this.raf != null) this.canvas.cancelAnimationFrame(this.raf);
    this.raf = null;
  }
}

// A phone draws the camera image into the framebuffer, where glass samples it.
// The simulator's backdrop is a page element behind a transparent canvas, so
// glass would turn black. Draw a stand-in into the off-screen copy only: the
// canvas stays transparent, because DevTools stacks it above the page controls.
export function withSimulatedBackdrop(drawContent, eyeHeight = 1.5) {
  let mesh;
  function create(renderer) {
    const material = new ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { toWorld: { value: new Matrix4() }, eye: { value: new Vector3() }, eyeHeight: { value: eyeHeight } },
      vertexShader: 'varying vec2 ndc; void main() { ndc = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: `
        uniform mat4 toWorld;
        uniform vec3 eye;
        uniform float eyeHeight;
        varying vec2 ndc;
        void main() {
          vec4 far = toWorld * vec4(ndc, 1.0, 1.0);
          vec3 ray = normalize(far.xyz / far.w - eye);
          float down = max(-ray.y, 0.0001);
          vec2 ground = eye.xz + ray.xz * eyeHeight / down;
          vec2 cell = abs(fract(ground + 0.5) - 0.5) / max(fwidth(ground), vec2(0.0001));
          float line = (1.0 - smoothstep(0.0, 1.2, min(cell.x, cell.y))) * smoothstep(0.03, 0.2, down);
          vec3 horizon = vec3(0.86, 0.90, 0.90);
          vec3 sky = mix(horizon, vec3(0.57, 0.68, 0.74), smoothstep(0.0, 0.6, ray.y));
          vec3 floorColor = mix(vec3(0.52, 0.58, 0.59), vec3(0.32, 0.40, 0.40), smoothstep(0.0, 0.7, down));
          vec3 display = ray.y < 0.0 ? mix(floorColor, horizon, 0.3 * line) : sky;
          gl_FragColor = vec4(sRGBTransferEOTF(vec4(display, 1.0)).rgb, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), material);
    quad.name = 'simulated-backdrop';
    quad.frustumCulled = false;
    // After the shared framebuffer copy, before every model.
    quad.renderOrder = -1e9;
    quad.raycast = () => {};
    quad.onBeforeRender = (_renderer, _scene, camera) => {
      material.colorWrite = renderer.getRenderTarget() !== null;
      material.uniforms.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      material.uniforms.eye.value.setFromMatrixPosition(camera.matrixWorld);
    };
    return quad;
  }
  return {
    draw(renderer, scene, ...rest) {
      mesh ??= create(renderer);
      scene.add(mesh);
      try { drawContent(renderer, scene, ...rest); } finally { mesh.removeFromParent(); }
    },
    dispose() { mesh?.geometry.dispose(); mesh?.material.dispose(); mesh = null; },
  };
}
