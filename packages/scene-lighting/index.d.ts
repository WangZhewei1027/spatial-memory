import type { AmbientLight, Camera, DataTexture, DirectionalLight, Group, Object3D, Scene, WebGLRenderer } from 'three';
import type { SceneLighting } from './config.js';
export * from './config.js';
export interface SceneLightingRig {
  root: Group; ambient: AmbientLight; sun: DirectionalLight;
  apply(settings?: Readonly<SceneLighting>, placement?: Object3D): void;
  renderGlass(camera: Camera): void;
  dispose(): void;
}
export function createSceneLighting(renderer: WebGLRenderer, scene: Scene): SceneLightingRig;
export function renderSceneContent(renderer: WebGLRenderer, scene: Scene, camera: Camera, content: Object3D, lighting: SceneLightingRig): void;
export interface SceneText { content: string; fontSize: number; width: number; color: string; align: 'left' | 'center' | 'right'; backgroundColor?: string | null }
export function createTextTexture(canvas: HTMLCanvasElement, text: SceneText): { texture: DataTexture; height: number };
