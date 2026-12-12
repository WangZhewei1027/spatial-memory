import { BufferAttribute, BufferGeometry, Color, Points, PointsMaterial, Raycaster, Sphere, SRGBColorSpace, Vector2, type Camera } from "three";
import { mapPointWriter, type VpsCalibration, type VpsVec3 } from "@/lib/vps/contracts";
import { indexDensePoints } from "./vps-cloud-picking";

export interface VpsCloud {
  kind: "sparse" | "dense";
  positions: Float32Array;
  colors: Float32Array | Uint16Array;
}

/** Coordinates in the preview file are raw COLMAP values. Geometry is always in scene meters. */
export function decodeVpsCloud(raw: unknown, calibration: VpsCalibration): VpsCloud {
  if (!raw || typeof raw !== "object" || !("positions" in raw) || !("colors" in raw)) throw new Error("VPS_POINT_CLOUD_INVALID");
  const { positions, colors } = raw;
  if (!Array.isArray(positions) || !Array.isArray(colors) || !positions.length || positions.length !== colors.length ||
    positions.length % 3 || positions.length > 60000 * 3 || !positions.every(Number.isFinite) ||
    !colors.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) throw new Error("VPS_POINT_CLOUD_INVALID");
  const xyz = new Float32Array(positions.length);
  const rgb = new Float32Array(colors.length);
  const color = new Color();
  const write = mapPointWriter(calibration);
  for (let i = 0; i < xyz.length; i += 3) {
    write(positions[i], positions[i + 1], positions[i + 2], xyz, i);
    color.setRGB(colors[i] / 255, colors[i + 1] / 255, colors[i + 2] / 255, SRGBColorSpace).toArray(rgb, i);
  }
  if (!xyz.every(Number.isFinite)) throw new Error("VPS_POINT_CLOUD_INVALID");
  return { kind: "sparse", positions: xyz, colors: rgb };
}

export function createVpsReference(cloud: VpsCloud) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(cloud.positions, 3));
  geometry.setAttribute("color", new BufferAttribute(cloud.colors, 3, cloud.colors instanceof Uint16Array));
  geometry.computeBoundingBox();
  geometry.boundingSphere = geometry.boundingBox!.getBoundingSphere(new Sphere());
  const material = new PointsMaterial({ vertexColors: true, size: 2, sizeAttenuation: false, toneMapped: false });
  const points = new Points(geometry, material);
  points.name = "VPS map";
  const raycaster = new Raycaster();
  const tolerance = 0.045;
  let pickDense: ReturnType<typeof indexDensePoints> | undefined;
  return {
    points,
    /** Drop on the nearest visible sample within the mouse's pointing tolerance. */
    pick(camera: Camera, rect: Pick<DOMRect, "left" | "top" | "width" | "height">, x: number, y: number): VpsVec3 | null {
      if (!rect.width || !rect.height) return null;
      raycaster.setFromCamera(new Vector2((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2), camera);
      if (cloud.kind === "dense") {
        pickDense ??= indexDensePoints(cloud.positions, geometry.boundingBox!, tolerance);
        return pickDense(raycaster.ray);
      }
      raycaster.params.Points.threshold = tolerance;
      const index = raycaster.intersectObject(points, false)[0]?.index;
      if (index == null) return null;
      const offset = index * 3;
      return [cloud.positions[offset], cloud.positions[offset + 1], cloud.positions[offset + 2]];
    },
    dispose() { points.removeFromParent(); material.dispose(); geometry.dispose(); },
  };
}
