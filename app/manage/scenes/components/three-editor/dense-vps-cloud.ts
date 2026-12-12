import { Color, SRGBColorSpace } from "three";
import { mapPointWriter, type VpsCalibration } from "@/lib/vps/contracts";
import type { VpsCloud } from "./vps-cloud";

const maxPoints = 4_000_000;
const stride = 15;
const invalid = () => new Error("VPS_POINT_CLOUD_INVALID");
const linearColors = Uint16Array.from({ length: 256 }, (_, byte) => {
  const channel = byte / 255;
  return Math.round(new Color().setRGB(channel, channel, channel, SRGBColorSpace).r * 65535);
});

/** A dense manifest references only the PLY URL supplied by the authenticated preview API. */
export function densePreviewCount(metadata: unknown): number | null {
  if (!metadata || typeof metadata !== "object" || !("format" in metadata)) return null;
  if (metadata.format !== "binary-ply-rgb-v1" || !("pointCount" in metadata)) throw invalid();
  const count = metadata.pointCount;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > maxPoints) throw invalid();
  return count;
}

/** Decode the worker's packed XYZ/RGB stream directly into calibrated GPU attributes. */
export async function readDenseVpsCloud(response: Response, count: number, calibration: VpsCalibration): Promise<VpsCloud> {
  if (!response.body || !Number.isInteger(count) || count < 1 || count > maxPoints) throw invalid();
  const header = new TextEncoder().encode([
    "ply", "format binary_little_endian 1.0", `element vertex ${count}`,
    "property float x", "property float y", "property float z",
    "property uchar red", "property uchar green", "property uchar blue", "end_header", "",
  ].join("\n"));
  const expected = header.length + count * stride;
  const positions = new Float32Array(count * 3);
  const colors = new Uint16Array(count * 3);
  const write = mapPointWriter(calibration);
  // Network chunks can split any field. Retain at most one small block of vertex records.
  const block = new Uint8Array(stride * 4096);
  const view = new DataView(block.buffer);
  let received = 0, buffered = 0, target = 0;
  function unpack() {
    for (let i = 0; i < buffered; i += stride, target += 3) {
      write(view.getFloat32(i, true), view.getFloat32(i + 4, true), view.getFloat32(i + 8, true), positions, target);
      if (!Number.isFinite(positions[target]) || !Number.isFinite(positions[target + 1]) || !Number.isFinite(positions[target + 2])) throw invalid();
      colors[target] = linearColors[block[i + 12]];
      colors[target + 1] = linearColors[block[i + 13]];
      colors[target + 2] = linearColors[block[i + 14]];
    }
    buffered = 0;
  }
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (received + value.length > expected) throw invalid();
      let i = 0;
      while (i < value.length && received + i < header.length) {
        if (value[i] !== header[received + i]) throw invalid();
        i++;
      }
      received += value.length;
      while (i < value.length) {
        const length = Math.min(block.length - buffered, value.length - i);
        block.set(value.subarray(i, i + length), buffered);
        buffered += length;
        i += length;
        if (buffered === block.length) unpack();
      }
    }
    if (received !== expected) throw invalid();
    unpack();
    return { kind: "dense", positions, colors };
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
