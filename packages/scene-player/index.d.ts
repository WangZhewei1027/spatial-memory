import type { AnimationAction, AnimationClip, AnimationMixer, Group, Material, Object3D, PerspectiveCamera, Vector3 } from 'three';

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
  trim(): void;
  dispose(): void;
}
