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

export const VPS_IDENTITY: VpsCalibration = { origin: [0, 0, 0], up: [0, 1, 0], xAxis: [1, 0, 0], metersPerUnit: 1 };
/** Largest video the website accepts, in bytes. */
export const VPS_VIDEO_BYTES = 2147483647;
export const VPS_VIDEO_TYPES = [".360", ".mp4", ".mov", ".m4v"] as const;
/** A map built on one's own computer arrives as its two final files. The localization function keeps an index on a small disk. */
export const VPS_INDEX_BYTES = 250_000_000;
export const VPS_PREVIEW_POINTS = 4_000_000;
export const VPS_POINTS_BYTES = 1024 + 15 * VPS_PREVIEW_POINTS;

export type VpsMapState = "uploading" | "building" | "ready" | "failed";
export interface VpsBuildIssue {
  level: "warn" | "fail";
  message: string;
  tip: string;
}
/** What the build function reports while it works and when it ends. Lengths are meters. */
export interface VpsBuildStatus {
  /** Which start of the job wrote this. A retry begins a new attempt in the same place. */
  attempt: string | null;
  state: "running" | "ready" | "failed";
  step: number;
  steps: number;
  stage: string;
  progress: number;
  startedAt: string | null;
  updatedAt: string | null;
  issues: VpsBuildIssue[];
  result: {
    pointCount: number;
    imageCount: number;
    areaMeters: [number, number] | null;
    ceilingMeters: number | null;
    scaleSource: string | null;
    tests: number | null;
    located: number | null;
  } | null;
}
export interface VpsMapRecord {
  id: string;
  mapId: string;
  name: string;
  state: VpsMapState;
  source: "video" | "files" | "colmap-zip";
  sourceName: string | null;
  sourceBytes: number;
  createdAt: string;
  readyAt: string | null;
  calibration: VpsCalibration;
  pointCount: number | null;
  imageCount: number | null;
  /** Scenes that position their content with this map. Changing its calibration moves them all. */
  sceneCount: number;
  /** A top view of a map built from a video. The address is short-lived. */
  previewUrl: string | null;
  build: (VpsBuildStatus & { stalled: boolean }) | null;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const count = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) <= 2147483647;
const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const time = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);

/** The status document comes from storage. Keep only what the page shows, in known shapes. */
export function parseVpsBuildStatus(value: unknown): VpsBuildStatus | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const state = raw.state;
  if (state !== "running" && state !== "ready" && state !== "failed") return null;
  if (!Number.isInteger(raw.step) || !Number.isInteger(raw.steps) || !finite(raw.progress)) return null;
  const steps = Math.min(Math.max(raw.steps as number, 1), 50);
  const issues = (Array.isArray(raw.issues) ? raw.issues : []).slice(0, 20).flatMap((item): VpsBuildIssue[] => {
    if (!item || typeof item !== "object") return [];
    const { level, message, tip } = item as Record<string, unknown>;
    return (level === "warn" || level === "fail") && typeof message === "string" && message
      ? [{ level, message: text(message, 300), tip: text(tip, 300) }]
      : [];
  });
  let result: VpsBuildStatus["result"] = null;
  if (state === "ready") {
    const r = raw.result && typeof raw.result === "object" ? (raw.result as Record<string, unknown>) : {};
    if (!count(r.pointCount) || !count(r.imageCount)) return null;
    const area = Array.isArray(r.areaMeters) && r.areaMeters.length === 2 && r.areaMeters.every(finite) ? (r.areaMeters as [number, number]) : null;
    result = {
      pointCount: r.pointCount,
      imageCount: r.imageCount,
      areaMeters: area,
      ceilingMeters: finite(r.ceilingMeters) ? r.ceilingMeters : null,
      scaleSource: text(r.scaleSource, 40) || null,
      tests: count(r.tests) ? r.tests : null,
      located: Number.isInteger(r.located) && (r.located as number) >= 0 ? (r.located as number) : null,
    };
  }
  return {
    attempt: text(raw.attempt, 60) || null,
    state,
    step: Math.min(Math.max(raw.step as number, 1), steps),
    steps,
    stage: text(raw.stage, 40),
    progress: Math.min(Math.max(raw.progress, 0), 1),
    startedAt: time(raw.startedAt),
    updatedAt: time(raw.updatedAt),
    issues,
    result,
  };
}

/** A placement of points in the scene: p' = scale · rotate(p) + position, in meters. */
export interface VpsAdjustment {
  position: VpsVec3;
  /** Unit quaternion x, y, z, w. */
  quaternion: [number, number, number, number];
  scale: number;
}

/**
 * The calibration after the map was moved, turned or resized in the scene.
 * A calibration reads p_scene = s · R · (p_map − origin), with the rows of R being x, y and z.
 * Phones use the same numbers, so a new scale changes what one meter is for them too.
 */
export function adjustVpsCalibration(calibration: VpsCalibration, adjustment: VpsAdjustment): VpsCalibration | null {
  const [qx, qy, qz, qw] = adjustment.quaternion;
  const norm = Math.hypot(qx, qy, qz, qw);
  if (!(norm > 1e-8) || !(adjustment.scale > 0) || !adjustment.position.every(Number.isFinite)) return null;
  const x = qx / norm, y = qy / norm, z = qz / norm, w = qw / norm;
  const q: [VpsVec3, VpsVec3, VpsVec3] = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
  const ax = calibration.xAxis, ay = calibration.up;
  const az: VpsVec3 = [ax[1] * ay[2] - ax[2] * ay[1], ax[2] * ay[0] - ax[0] * ay[2], ax[0] * ay[1] - ax[1] * ay[0]];
  const row = (r: VpsVec3): VpsVec3 => [0, 1, 2].map((i) => r[0] * ax[i] + r[1] * ay[i] + r[2] * az[i]) as VpsVec3;
  const nx = row(q[0]), ny = row(q[1]), nz = row(q[2]);
  const scale = calibration.metersPerUnit * adjustment.scale;
  const t = adjustment.position;
  const origin = [0, 1, 2].map((i) => calibration.origin[i] - (t[0] * nx[i] + t[1] * ny[i] + t[2] * nz[i]) / scale) as VpsVec3;
  return parseVpsCalibration({ origin, up: ny, xAxis: nx, metersPerUnit: scale });
}

/** Where a calibration puts the map in the scene, in the form a 3D editor moves things with. */
export function vpsPlacement(calibration: VpsCalibration): VpsAdjustment {
  const x = calibration.xAxis, y = calibration.up, s = calibration.metersPerUnit, o = calibration.origin;
  const z: VpsVec3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const trace = x[0] + y[1] + z[2];
  let q: [number, number, number, number];
  if (trace > 0) {
    const k = 2 * Math.sqrt(trace + 1);
    q = [(z[1] - y[2]) / k, (x[2] - z[0]) / k, (y[0] - x[1]) / k, k / 4];
  } else if (x[0] > y[1] && x[0] > z[2]) {
    const k = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]);
    q = [k / 4, (x[1] + y[0]) / k, (x[2] + z[0]) / k, (z[1] - y[2]) / k];
  } else if (y[1] > z[2]) {
    const k = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]);
    q = [(x[1] + y[0]) / k, k / 4, (y[2] + z[1]) / k, (x[2] - z[0]) / k];
  } else {
    const k = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
    q = [(x[2] + z[0]) / k, (y[2] + z[1]) / k, k / 4, (y[0] - x[1]) / k];
  }
  const dot = (axis: VpsVec3) => -s * (axis[0] * o[0] + axis[1] * o[1] + axis[2] * o[2]);
  return { position: [dot(x), dot(y), dot(z)], quaternion: q, scale: s };
}

/** The calibration that puts the map at this placement. */
export const vpsCalibrationAt = (placement: VpsAdjustment) => adjustVpsCalibration(VPS_IDENTITY, placement);

/** Two calibrations that place every point within a fraction of a millimeter of each other. */
export function sameVpsCalibration(a: VpsCalibration, b: VpsCalibration) {
  const near = (p: number, q: number) => Math.abs(p - q) <= 1e-7 * Math.max(1, Math.abs(p), Math.abs(q));
  return near(a.metersPerUnit, b.metersPerUnit) && [0, 1, 2].every((i) => near(a.origin[i], b.origin[i]) && near(a.up[i], b.up[i]) && near(a.xAxis[i], b.xAxis[i]));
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
