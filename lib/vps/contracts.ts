/** The editor is Y-up, X cross Y is Z, and one editor unit is one meter. */
export type VpsVec3 = [number, number, number];
export interface VpsCalibration {
  origin: VpsVec3;
  up: VpsVec3;
  xAxis: VpsVec3;
  metersPerUnit: number;
}

export interface VpsMapSummary {
  id: string;
  mapId: string;
  revision: number;
  name: string;
  calibration: VpsCalibration;
  pointCount: number;
}

function vector(value: unknown): value is VpsVec3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e12)
  );
}
const dot = (a: VpsVec3, b: VpsVec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function unit(v: VpsVec3): VpsVec3 | null {
  const norm = Math.hypot(...v);
  return norm < 1e-8 ? null : [v[0] / norm, v[1] / norm, v[2] / norm];
}

/** Canonicalize the uploaded axes once, so phone and editor share an orthonormal basis. */
export function parseVpsCalibration(value: unknown): VpsCalibration | null {
  if (!value || typeof value !== "object") return null;
  const { origin, up, xAxis, metersPerUnit } = value as Partial<VpsCalibration>;
  if (
    !vector(origin) ||
    !vector(up) ||
    !vector(xAxis) ||
    typeof metersPerUnit !== "number" ||
    !Number.isFinite(metersPerUnit) ||
    metersPerUnit <= 0 ||
    metersPerUnit > 1e9
  )
    return null;
  const y = unit(up),
    right = unit(xAxis);
  if (!y || !right) return null;
  const projection = dot(y, right);
  const x = unit([right[0] - projection * y[0], right[1] - projection * y[1], right[2] - projection * y[2]]);
  return x ? { origin, up: y, xAxis: x, metersPerUnit } : null;
}

/** Precompute the map basis once when converting a full point cloud. */
export function mapPointWriter(calibration: VpsCalibration) {
  const { origin, up: y, xAxis: x, metersPerUnit: s } = calibration;
  const z: VpsVec3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return (px: number, py: number, pz: number, target: Float32Array | VpsVec3, offset: number) => {
    const dx = px - origin[0], dy = py - origin[1], dz = pz - origin[2];
    target[offset] = s * (x[0] * dx + x[1] * dy + x[2] * dz);
    target[offset + 1] = s * (y[0] * dx + y[1] * dy + y[2] * dz);
    target[offset + 2] = s * (z[0] * dx + z[1] * dy + z[2] * dz);
  };
}

export function mapPointToScene(calibration: VpsCalibration, point: VpsVec3): VpsVec3 {
  const result: VpsVec3 = [0, 0, 0];
  mapPointWriter(calibration)(...point, result, 0);
  return result;
}
