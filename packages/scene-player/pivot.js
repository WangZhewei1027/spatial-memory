import { Box3, Group } from 'three';

/**
 * Imported models often carry an offset pivot (e.g. Sketchfab/FBX exports).
 * Writes the offset that puts the bounding box's bottom-center on the origin.
 */
export function groundOffset(object, target) {
  const bounds = new Box3().setFromObject(object);
  if (bounds.isEmpty()) return target.set(0, 0, 0);
  return target.set(-(bounds.min.x + bounds.max.x) / 2, -bounds.min.y, -(bounds.min.z + bounds.max.z) / 2);
}

/** Wraps the model so the offset stays outside what its AnimationMixer drives. */
export function groundPivot(model) {
  const pivot = new Group();
  pivot.name = 'pivot';
  groundOffset(model, pivot.position);
  pivot.add(model);
  return pivot;
}
