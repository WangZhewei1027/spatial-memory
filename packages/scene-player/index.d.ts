import type { AnimationAction, AnimationClip, AnimationMixer, Camera, Group, Material, Object3D, PerspectiveCamera, Shape, Texture, Vector3 } from 'three';
import type { SceneText } from '../scene-lighting/index.js';

export function groundOffset(object: Object3D, target: Vector3): Vector3;
export function groundPivot(model: Object3D): Group;

export function sceneFarPlane(camera: PerspectiveCamera, content: Object3D, minimum?: number, reference?: Object3D): number;
export function updateCameraClipping(camera: PerspectiveCamera, content: Object3D, reference?: Object3D, minimum?: number): void;

export interface MaterialRecord { material: Material; opacity: number; transparent: boolean; depthWrite: boolean }
export function materialRecord(material: Material): MaterialRecord;
export function isolateMaterials(object: Object3D): MaterialRecord[];
export function applyOpacity(records: readonly MaterialRecord[], opacity: number): void;

export interface ClipSelection { clipIndex?: number; clipName?: string }
export function selectClip<T extends { name: string }>(animations: readonly T[], animation: ClipSelection | null | undefined): T | null;
export function startClip(mixer: AnimationMixer, clip: AnimationClip): AnimationAction;

export function disposeTree(root: Object3D | null | undefined, options?: { shared?: boolean }): void;
export interface ModelHandle<T> { ready: Promise<T>; release(): void }
export class ModelCache<T extends { scene: Object3D } = { scene: Object3D }> {
  constructor(options: { load: (url: string) => Promise<T>; capacity?: number; closedMessage?: string });
  readonly closed: boolean;
  acquire(url: string): ModelHandle<T>;
  /** A clone for one caller. Free it with `disposeTree(object)` and `release()`. */
  instance(url: string): Promise<ModelInstance>;
  trim(): void;
  dispose(): void;
}
export interface ModelInstance { object: Object3D; animations: AnimationClip[]; release(): void }

export interface GLTFDocument { extensionsRequired?: string[]; [key: string]: unknown }
export function unpackGLTF(bytes: ArrayBuffer): { json: GLTFDocument; binary?: ArrayBuffer };
export function resolveURI(uri: string, base: string): string;
/** Required compression that phones cannot decode (Draco, Meshopt). */
export function unsupportedCompression(json: GLTFDocument | null | undefined): string[];
export interface GLTFPlatform {
  readBytes(uri: string): Promise<ArrayBuffer>;
  loadTexture(source: { uri?: string; buffer?: ArrayBuffer; mimeType?: string }): Promise<Texture>;
}
export function loadGLTF(platform: GLTFPlatform, url: string): Promise<{ scene: Object3D; animations: AnimationClip[] }>;

export interface SceneManifest { assetId?: string; schemaVersion: number; content: SceneContent; resources: Record<string, SceneResource> }
export interface SceneContent {
  kind: 'composition'; units: 'meters'; loop: boolean; durationSeconds: number | null;
  instances: SceneInstance[]; groups?: SceneInstance[]; assets: Record<string, unknown>;
  viewerPosition?: [number, number, number]; lighting?: unknown;
}
export interface SceneInstance {
  id: string; asset?: string; parent?: string;
  position: number[]; rotation: number[]; scale: number[];
  tracks?: Record<string, unknown>; opacity?: number; text?: SceneText;
  timing?: { startSeconds: number; endSeconds: number | null; fadeInSeconds: number; fadeOutSeconds: number };
  media?: Partial<MediaSettings> & { spatial?: { enabled: boolean; refDistance: number; maxDistance: number; rolloffFactor: number } };
  animation?: ({ clipIndex?: number; clipName?: string } & { startSeconds: number; loop: boolean }) | null;
}
export interface SceneResource { kind?: SceneResourceKind; url: string }
export type SceneResourceKind = 'model' | 'image' | 'audio' | 'video';
/** Rejects a manifest this player cannot play. The thrown error has `kind: 'protocol'`. */
export function validateManifest(manifest: unknown): {
  content: SceneContent; resources: Record<string, SceneResource>; list: SceneInstance[]; groupList: SceneInstance[];
  kindOf(instance: SceneInstance): SceneResourceKind | 'text';
};

export interface MediaSettings { trimStartSeconds: number; trimEndSeconds: number | null; playbackRate: 1; volume: number; muted: boolean; loop: boolean }
export const DEFAULT_MEDIA: MediaSettings;
export interface MediaPlaybackState {
  visible: boolean; opacity: number;
  /** Position in the file, in seconds. */
  sourceTime: number;
  shouldPlay: boolean;
  /** 0 to 1, with the volume track, the fade and the spatial gain applied. */
  volume: number;
  /** Which pass of a looping source this is; a change means "start again". */
  cycle: number;
}
export function sampleMediaPlayback(
  instance: { timing?: SceneInstance['timing']; media?: Partial<MediaSettings>; opacity?: number; tracks?: unknown },
  time: number, playing: boolean, sceneDuration: number | null, sourceDuration?: number, spatialGain?: number,
): MediaPlaybackState;

export interface MediaContext { readonly disposed: boolean; onDispose(callback: () => void): () => void; dispose(): void }
export interface MediaPlaybackHandle { readonly duration?: number; sync(...args: unknown[]): void; dispose(): void }
export interface SurfaceOptions {
  canvas?: unknown; mediaContext?: MediaContext | null;
  onError?(error: unknown): void; onWarning?(error: unknown): void; onDiagnostic?(event: Record<string, unknown>): void;
  isCancelled?(): boolean;
}
export interface SceneSurface {
  object: Group; materials: Material[];
  readonly audio: MediaPlaybackHandle | null; readonly video: MediaPlaybackHandle | null;
  sync(time: number, playing: boolean, sceneDuration: number | null, prepared?: boolean, spatial?: { gain: number; pan: number }, revision?: number): void;
  dispose(): void;
}
export type CreateSurface = (instance: SceneInstance, resource: SceneResource | undefined, options?: SurfaceOptions) => Promise<SceneSurface>;
/** The platform half of text, images, video and audio. Decoding and sound stay with the host. */
export interface SurfacePlatform {
  loadTexture(url: string, options: { canvas?: unknown }): Promise<Texture>;
  createTextCanvas(): unknown;
  createMediaContext(): MediaContext;
  createAudioPlayback(url: string, settings: MediaSettings, context: Record<string, unknown>): Promise<MediaPlaybackHandle>;
  createVideoPlayback(url: string, material: Material, resize: (width: number, height: number) => void, context: Record<string, unknown>): Promise<MediaPlaybackHandle & { hasAudio?: boolean; path?: string }>;
  createVideoSoundtrack(path: string, context: Record<string, unknown>): Promise<MediaPlaybackHandle>;
}
export function createSurfaceFactory(platform: SurfacePlatform): CreateSurface;

export type CompositionState = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'error' | 'disposed';
export interface CompositionDiagnostics { assetId?: string; instanceId: string | null; alias: string | null; kind: string; message: string }
export interface CompositionPlayer {
  readonly kind: 'composition';
  readonly state: CompositionState;
  readonly root: Group;
  readonly viewerPosition?: [number, number, number];
  readonly time: number;
  readonly duration: number | null;
  readonly diagnostics: CompositionDiagnostics | null;
  readonly instances: readonly { id: string; kind: string; instanceRoot: Group; object: Object3D }[];
  load(): Promise<void>;
  play(): void; pause(): void; seek(seconds: number): void; restart(): void;
  /** Advances the scene clock by `dt` seconds and applies every instance. */
  update(dt: number): void;
  tap(): boolean;
  dispose(): void;
}
export interface CompositionOptions {
  loadModel?(url: string): Promise<ModelInstance>;
  createSurface?: CreateSurface;
  createMediaContext?(): MediaContext;
  canvas?: unknown;
  onState?(state: CompositionState, message: string, player: CompositionPlayer): void;
  onWarning?(error: Error): void;
  onDiagnostic?(event: Record<string, unknown>): void;
  /** The camera that hears spatial audio. */
  getListenerCamera?(): Camera | null | undefined;
}
export function createCompositionPlayer(manifest: SceneManifest, options?: CompositionOptions): CompositionPlayer;
export function clipTime(local: number, clipDuration: number, loop: boolean): number;

export interface TextCanvasFactory { (options: { type: '2d'; width: number; height: number }): unknown }
export interface TextAssetConfig { text_color?: string; background_color?: string; text_size?: number | string }
/** A text bubble: a group with `userData.textLayout` and, unless plain, `userData.bubble`. */
export function createTextAsset(text: string, config: TextAssetConfig | undefined, style: string | undefined, createCanvas: TextCanvasFactory): Group;
export function layoutText(text: string, measure: (value: string) => number, maxWidth?: number): { lines: string[]; width: number };
export function splitGraphemes(text: string): string[];
export function roundedShape(width: number, height: number, radius: number): Shape;
export function traceBubble<T extends Shape>(path: T, width: number, height: number, radius: number, tailWidth?: number, tailHeight?: number, tailX?: number): T;
export const BUBBLE: { radius: number; border: number; tailWidth: number; tailHeight: number; color: string; opacity: number; borderOpacity: number };
