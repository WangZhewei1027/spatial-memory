const { THREE } = require("#host/three");
const { validMatrix } = require("#host/pose-matrix");

// Both SDKs provide rigid camera poses. A singular view can be emitted while
// tracking starts, and a reflection is never a valid rear-camera pose.
function isRigidPose(matrix) {
  const e = matrix.elements;
  if (!validMatrix(e) || Math.abs(e[3]) + Math.abs(e[7]) + Math.abs(e[11]) > 1e-4
    || Math.abs(e[15] - 1) > 1e-4) return false;
  const x = new THREE.Vector3().setFromMatrixColumn(matrix, 0);
  const y = new THREE.Vector3().setFromMatrixColumn(matrix, 1);
  const z = new THREE.Vector3().setFromMatrixColumn(matrix, 2);
  return Math.abs(x.lengthSq() - 1) < 0.002 && Math.abs(y.lengthSq() - 1) < 0.002
    && Math.abs(x.dot(y)) < 0.002 && x.cross(y).distanceToSquared(z) < 0.002 ** 2;
}

/**
 * Calibrate the top-left-origin image downsampled from the displayed VK camera
 * background, before drawing virtual content. Copy the synchronous capture pose. If
 * the native projection contains an image-plane roll, its rows describe the
 * actual right/up axes of the submitted image in native camera coordinates.
 * @param {ArrayLike<number>} worldFromCamera Column-major VK metric pose
 * @param {ArrayLike<number>} projection Native GL camera projection, column-major
 * @param {number} width Submitted image width
 * @param {number} height Submitted image height
 * @returns {{worldFromCamera: number[], intrinsics: {fx:number, fy:number, cx:number, cy:number}} | null}
 */
function captureQueryCamera(worldFromCamera, projection, width, height) {
  if (!validMatrix(worldFromCamera) || !validMatrix(projection) ||
    !Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) return null;
  const world = new THREE.Matrix4().fromArray(worldFromCamera);
  if (!isRigidPose(world)) return null;
  const p = projection;
  if (Math.abs(p[3]) + Math.abs(p[7]) + Math.abs(p[12]) + Math.abs(p[13]) + Math.abs(p[15]) > 1e-5
    || Math.abs(p[11] + 1) > 1e-5) return null;
  const horizontal = Math.hypot(p[0], p[4]), vertical = Math.hypot(p[1], p[5]);
  if (horizontal < 1e-6 || vertical < 1e-6) return null;
  const cos = p[0] / horizontal, sin = p[4] / horizontal;
  // A COLMAP PINHOLE camera has orthogonal axes and cannot encode a mirror or skew.
  if (Math.abs(p[1] / vertical + sin) > 0.001 || Math.abs(p[5] / vertical - cos) > 0.001) return null;
  world.multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(sin, cos)));
  return {
    worldFromCamera: world.toArray(),
    intrinsics: { fx: width * horizontal / 2, fy: height * vertical / 2,
      cx: width * (1 - p[8]) / 2, cy: height * (1 + p[9]) / 2 },
  };
}

function mapFromScene(calibration) {
  if (!calibration) return null;
  const { origin, up, xAxis, metersPerUnit } = calibration;
  if (!validMatrix(origin, 3) || !validMatrix(up, 3) || !validMatrix(xAxis, 3)
    || !Number.isFinite(metersPerUnit) || metersPerUnit <= 0) return null;
  const y = new THREE.Vector3().fromArray(up).normalize();
  const x = new THREE.Vector3().fromArray(xAxis).normalize();
  x.addScaledVector(y, -x.dot(y));
  if (y.lengthSq() < 0.99 || x.lengthSq() < 1e-6) return null;
  x.normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Matrix4().makeBasis(x, y, z).scale(new THREE.Vector3().setScalar(1 / metersPerUnit))
    .setPosition(...origin);
}

// Map camera rows use CV axes (right, down, forward). Only map translations are
// converted to meters; the capture pose and authored geometry are already metric.
function alignScene(sceneToMap, metersPerUnit, mapFromCameraRows, worldFromQueryCamera) {
  if (!sceneToMap || !validMatrix(worldFromQueryCamera) || !Array.isArray(mapFromCameraRows)
    || mapFromCameraRows.length !== 3 || !mapFromCameraRows.every(row => validMatrix(row, 4))) return null;
  const world = new THREE.Matrix4().fromArray(worldFromQueryCamera);
  const mapFromCV = new THREE.Matrix4().set(...mapFromCameraRows[0], ...mapFromCameraRows[1],
    ...mapFromCameraRows[2], 0, 0, 0, 1);
  if (!isRigidPose(world) || !isRigidPose(mapFromCV)) return null;
  return world.multiply(new THREE.Matrix4().makeScale(metersPerUnit, -metersPerUnit, -metersPerUnit))
    .multiply(mapFromCV.invert()).multiply(sceneToMap);
}

module.exports = { captureQueryCamera, mapFromScene, alignScene };
