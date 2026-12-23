import { Box3, Vector3 } from 'three';

/** A far plane that includes the current world bounds, animated groups included. */
export function sceneFarPlane(camera, content, minimum = 100, reference) {
  const bounds = new Box3().setFromObject(content);
  if (reference) bounds.expandByObject(reference);
  if (bounds.isEmpty()) return minimum;
  const center = bounds.getCenter(new Vector3()), radius = bounds.getSize(new Vector3()).length() / 2;
  const far = camera.position.distanceTo(center) + radius * 1.05;
  return Number.isFinite(far) ? Math.max(minimum, far, camera.near * 2) : Math.max(minimum, camera.far);
}

export function updateCameraClipping(camera, content, reference, minimum = 100) {
  const far = sceneFarPlane(camera, content, minimum, reference);
  if (far === camera.far) return;
  camera.far = far;
  camera.updateProjectionMatrix();
}
