import { Box3, Ray, Vector3 } from "three";
import type { VpsVec3 } from "@/lib/vps/contracts";

/** An index for drag-to-place. Render geometry keeps every sample in its original order. */
export function indexDensePoints(positions: Float32Array, bounds: Box3, tolerance: number) {
  const side = 32;
  const size = bounds.getSize(new Vector3()).divideScalar(side);
  const heads = new Int32Array(side ** 3).fill(-1);
  const next = new Int32Array(positions.length / 3);
  const cellCoordinate = (p: number, min: number, step: number) => step ? Math.min(side - 1, Math.floor((p - min) / step)) : 0;
  for (let i = 0, vertex = 0; i < positions.length; i += 3, vertex++) {
    const x = cellCoordinate(positions[i], bounds.min.x, size.x);
    const y = cellCoordinate(positions[i + 1], bounds.min.y, size.y);
    const z = cellCoordinate(positions[i + 2], bounds.min.z, size.z);
    const cell = x + side * (y + side * z);
    next[vertex] = heads[cell];
    heads[cell] = vertex;
  }
  const occupied: { bounds: Box3; head: number }[] = [];
  for (let i = 0; i < heads.length; i++) {
    if (heads[i] < 0) continue;
    const min = new Vector3(i % side, Math.floor(i / side) % side, Math.floor(i / (side * side))).multiply(size).add(bounds.min);
    // Include the tolerance around cell faces so adjacent-cell samples can still be picked.
    occupied.push({ bounds: new Box3(min, min.clone().add(size)).expandByScalar(tolerance), head: heads[i] });
  }
  const point = new Vector3(), delta = new Vector3();
  return (ray: Ray): VpsVec3 | null => {
    let distance = Infinity, found = -1;
    for (const cell of occupied) {
      if (!ray.intersectsBox(cell.bounds)) continue;
      for (let vertex = cell.head; vertex >= 0; vertex = next[vertex]) {
        point.fromArray(positions, 3 * vertex);
        delta.subVectors(point, ray.origin);
        const along = ray.direction.dot(delta);
        if (along >= 0 && along < distance && ray.distanceSqToPoint(point) < tolerance * tolerance) {
          distance = along;
          found = vertex;
        }
      }
    }
    return found < 0 ? null : point.fromArray(positions, 3 * found).toArray();
  };
}
