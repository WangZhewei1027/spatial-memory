/** Small map files in the layout the mapping script writes, for tests that must not depend on a real map. */
import { pointsHeader } from "../../lib/vps/map-files";

const PAGE = 4096;
type Arrays = Record<string, { dtype: string; shape: number[]; offset: number }>;

/** The layout of write_index in spatial-memory-vps/deploy/vps/map_index.py: 3 pictures, 5 points, 2 words, 7 observations. */
export function sampleIndex(change: (parts: { info: Record<string, unknown>; arrays: Arrays; view: DataView }) => void = () => {}) {
  const shapes: [string, string, number, number[]][] = [
    ["words", "<f4", 4, [2, 128]], ["xyz", "<f8", 8, [5, 3]], ["starts", "<i8", 8, [4]], ["vlad", "|i1", 1, [3, 256]], ["points", "<u4", 4, [7]], ["descriptors", "|u1", 1, [7, 128]],
  ];
  const arrays: Arrays = {};
  let offset = PAGE;
  for (const [name, dtype, width, shape] of shapes) {
    arrays[name] = { dtype, shape, offset };
    offset += Math.ceil((width * shape.reduce((a, b) => a * b, 1)) / PAGE) * PAGE;
  }
  const bytes = new Uint8Array(offset);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 256; i++) view.setFloat32(arrays.words.offset + i * 4, i / 256, true);
  for (let i = 0; i < 15; i++) view.setFloat64(arrays.xyz.offset + i * 8, i - 7.5, true);
  [0, 3, 3, 7].forEach((value, i) => view.setBigInt64(arrays.starts.offset + i * 8, BigInt(value), true));
  [0, 1, 4, 2, 3, 4, 0].forEach((value, i) => view.setUint32(arrays.points.offset + i * 4, value, true));
  const info = { arrays, size: offset, imageCount: 3, pointCount: 5 };
  change({ info, arrays, view });
  const header = new TextEncoder().encode(JSON.stringify(info));
  bytes.set(new TextEncoder().encode("SMVPSIX1"));
  view.setUint32(8, header.length, true);
  bytes.set(header, 12);
  return bytes;
}

export function samplePoints(count: number, change: (view: DataView, start: number) => void = () => {}, header = pointsHeader(count)) {
  const bytes = new Uint8Array(header.length + count * 15);
  bytes.set(new TextEncoder().encode(header));
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < count; i++) view.setFloat32(header.length + i * 15, i * 0.01, true);
  change(view, header.length);
  return bytes;
}
