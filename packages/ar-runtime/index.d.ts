import type { Group, Object3D, PerspectiveCamera, Scene, WebGLRenderer, WebGLRendererParameters } from 'three';
import type { SceneLightingRig } from '../scene-lighting/index.js';

/** A camera frame in the shape of WeChat VisionKit v2. Other engines are adapted to it by their hosts. */
export interface CameraFrame {
  camera: { viewMatrix: ArrayLike<number>; getProjectionMatrix(near: number, far: number): ArrayLike<number> };
  getCameraTexture(gl: WebGL2RenderingContext, format: 'yuv'): { yTexture?: WebGLTexture; uvTexture?: WebGLTexture } | null | undefined;
  getDisplayTransform(): ArrayLike<number>;
}
export interface NativeCameraSession {
  /** 1 while the engine reports a usable pose. */
  state?: number;
  version?: string;
  start(callback: (error?: unknown) => void): void;
  stop(): void;
  destroy(): void;
  getVKFrame(width: number, height: number): CameraFrame | null | undefined;
  hitTest?(x: number, y: number): { transform: ArrayLike<number> }[];
  requestAnimationFrame(callback: () => void): number;
  cancelAnimationFrame(handle: number): void;
  on(name: string, handler: (anchors: unknown) => void): void;
  off(name: string, handler: (anchors: unknown) => void): void;
}
/** How a host reaches its AR engine, and what the engine is called in messages. */
export interface CameraPlatform {
  api: { createVKSession(config: { version: 'v2' | 'v1'; track: unknown; gl: unknown }): NativeCameraSession | null | undefined };
  /** e.g. "VisionKit", "ARKit", "8th Wall". */
  name?: string;
  /** The name of the metric tracking mode when it differs, e.g. "VisionKit v2". */
  metricName?: string;
  /** Opt into single-plane tracking. Return true for native v2 compatibility errors only. */
  shouldRetryV1?(error: unknown): boolean;
  describeStartError?(error: unknown, version: 'v2' | 'v1'): string;
}
export type CameraState = 'starting' | 'running' | 'error';
export interface CameraSessionOptions extends CameraPlatform {
  gl: unknown;
  size(): { width: number; height: number };
  onFrame(frame: CameraFrame | null | undefined, timing: { now: number; acquireMs: number }): void;
  onState(state: CameraState, message?: string): void;
  onAnchors?(name: string, anchors: unknown): void;
  now?(): number;
  maxFps?: number;
  mode?: 'plane' | 'slam';
  planeHitTest?: boolean;
}
export class CameraSessionController {
  constructor(options: CameraSessionOptions);
  readonly mode: string;
  readonly version: string | null;
  readonly trackingHint?: string;
  readonly running: boolean;
  start(): void;
  stop(): void;
  isTracking(): boolean;
  hitTest(x?: number, y?: number): { transform: ArrayLike<number> }[];
  getDiagnostics(): Record<string, unknown>;
}

export interface FrameClockCanvas { requestAnimationFrame(callback: () => void): number; cancelAnimationFrame(handle: number): void }
export class SimulatedCameraSession {
  constructor(canvas: FrameClockCanvas, onFrame: (now: number) => void, onState: (state: 'running' | 'error', message?: string) => void);
  readonly mode: 'simulated';
  start(): void;
  stop(): void;
}
export function withSimulatedBackdrop<A extends unknown[]>(drawContent: (renderer: WebGLRenderer, scene: Scene, ...rest: A) => void, eyeHeight?: number): {
  draw(renderer: WebGLRenderer, scene: Scene, ...rest: A): void;
  dispose(): void;
};

export interface LayerFrame { dt: number; now: number; camera: PerspectiveCamera; tracking: boolean }
export interface RenderLayerDefinition {
  id: string;
  label?: string;
  order?: number;
  /** `world` follows the tracked camera; `view` stays fixed to the screen. */
  space?: 'world' | 'view';
  /** `isolated` clears depth first, so the layer draws over everything before it. */
  depth?: 'shared' | 'isolated';
  lit?: boolean;
  enabled?: boolean;
  actions?: Record<string, (payload?: unknown) => void>;
  /** Returning false disables the layer. */
  onFrame?(frame: LayerFrame): void | boolean;
  onPause?(): void;
  onResume?(): void;
  onReset?(reason: string): void;
  onResize?(size: { width: number; height: number }): void;
  onDispose?(): void;
}
export interface RenderLayerHandle {
  readonly root: Group;
  readonly active: boolean;
  readonly enabled: boolean;
  /** A check that turns false once the layer is cleared, paused or disabled. */
  capture(): () => boolean;
  mount(node: Object3D, options?: { current?: () => boolean; dispose?: () => void }): boolean;
  remove(node: Object3D): boolean;
  clear(reason?: string): void;
  setEnabled(enabled: boolean): void;
  dispose(): void;
}
export interface RenderLayerSnapshot { id: string; label: string; enabled: boolean; state: 'disposed' | 'disabled' | 'running' | 'paused'; nodes: number; error: string }
export class RenderLayers {
  constructor(options: {
    renderer: WebGLRenderer; camera: PerspectiveCamera;
    onError?(report: { moduleId: string; phase: string; error: unknown }): void;
    onChange?(snapshot: RenderLayerSnapshot[]): void;
    createLighting?(renderer: WebGLRenderer, scene: Scene): SceneLightingRig;
    drawContent?(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, content: Object3D, lighting: SceneLightingRig): void;
    getRenderError?(): Error | null;
  });
  readonly running: boolean;
  register(definition: RenderLayerDefinition): RenderLayerHandle;
  dispatch(moduleId: string, action: string, payload?: unknown): boolean;
  snapshot(): RenderLayerSnapshot[];
  start(): void;
  pause(): void;
  clear(reason?: string): void;
  resize(width: number, height: number): void;
  update(now: number, tracking: boolean): void;
  farPlane(): number;
  render(tracking: boolean): void;
  dispose(): void;
}

export type ARState = CameraState | 'tracking' | 'trackingready' | 'trackingrestored';
export interface ARRuntimeOptions {
  width: number; height: number;
  onReady(): void;
  onTick(dt: number): void;
  onState(state: ARState, message?: string): void;
  onCameraFrame?(frame: CameraFrame): void;
  requireTracking?(): boolean;
  onLayersChange?(snapshot: RenderLayerSnapshot[]): void;
  onLayerError?(report: { moduleId: string; phase: string; error: unknown }): void;
  debugTimings?: boolean;
  /** Draws against a fixed viewpoint without a camera, for development tools. */
  simulatedCamera?: boolean;
  planeHitTest?: boolean;
  camera?: CameraPlatform;
  platform?: {
    probe?(gl: unknown): unknown;
    createRenderer?(parameters: WebGLRendererParameters): WebGLRenderer;
    createBackground?(gl: unknown): { draw(frame: CameraFrame, renderer: WebGLRenderer, width: number, height: number): boolean; dispose(): void };
  };
}
export class ARRuntime {
  constructor(canvas: unknown, options: ARRuntimeOptions);
  readonly renderer: WebGLRenderer;
  readonly camera: PerspectiveCamera;
  readonly layers: RenderLayers;
  readonly session: CameraSessionController | SimulatedCameraSession;
  ready: boolean;
  resize(width: number, height: number): void;
  start(): void;
  stop(): void;
  dispose(): void;
}

export function validMatrix(values: ArrayLike<number> | null | undefined, size?: number): boolean;
export function syncCamera(target: PerspectiveCamera, source: CameraFrame['camera'] | null | undefined, near?: number, far?: number): boolean;
export function applyHitMatrix(object: Object3D, matrix: ArrayLike<number>): boolean;
export function createCameraBackground(gl: unknown): { draw(frame: CameraFrame, renderer: WebGLRenderer, width: number, height: number, packing?: 'ra' | 'rg'): boolean; dispose(): void };

export class ViewportFrameReader {
  constructor(gl: unknown, options?: { cameraName?: string });
  /** Starts a readback; returns pixels at once where the GPU cannot read asynchronously. */
  begin(sourceWidth: number, sourceHeight: number): ArrayBuffer | null;
  poll(): ArrayBuffer | null;
  cancel(): void;
  dispose(): void;
  width: number; height: number;
}

export function probeWebGL2(gl: unknown): { version: string; shadingLanguage: string; maxTextureSize: number };
export function createCanvasFacade(canvas: unknown, gl: unknown, width: number, height: number): unknown;
export function disposeRenderer(renderer: { dispose(): void } | null | undefined): void;
