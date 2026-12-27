/** Shared wire checks. The AR host additionally verifies proper rigid rotations. */
export function isVpsPose(value: unknown): value is number[][] {
  return Array.isArray(value) && value.length === 3
    && value.every(row => Array.isArray(row) && row.length === 4 && row.every(Number.isFinite));
}

export interface FocalCandidate {
  scale: number;
  map_from_camera: number[][];
}

// Only forward these two fields, even when a worker includes diagnostics.
export function parseFocalCandidate(value: unknown): FocalCandidate | null {
  if (!value || typeof value !== "object") return null;
  const { scale, map_from_camera } = value as Partial<FocalCandidate>;
  if (typeof scale !== "number" || !Number.isFinite(scale) || scale < 0.92 || scale > 1.08
    || (scale > 0.99 && scale < 1.01) || !isVpsPose(map_from_camera)) return null;
  return { scale, map_from_camera };
}
