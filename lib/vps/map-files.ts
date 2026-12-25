/**
 * Checks of a map that was built on someone's own computer and uploaded as its two final files.
 * The localization service and the editor read these files as they are, so nothing in them may
 * point outside the file or outside the map. The layout is the one written by write_index in
 * spatial-memory-vps/deploy/vps/map_index.py and by write_points in spatial-memory-mapping/mapping/package.py.
 */
import { invalid } from "@/lib/content-model/errors";
import { VPS_INDEX_BYTES, VPS_PREVIEW_POINTS } from "./contracts";

/** Bytes from start up to, not including, end. */
export type RangeReader = (start: number, end: number) => Promise<Uint8Array>;

const PAGE = 4096;
const BLOCK = 4 << 20;
const MAGIC = "SMVPSIX1";
const ARRAYS = [["words", "<f4", 4], ["xyz", "<f8", 8], ["starts", "<i8", 8], ["vlad", "|i1", 1], ["points", "<u4", 4], ["descriptors", "|u1", 1]] as const;
const badIndex = () => invalid("index.bin 不是有效的定位索引，请上传建图脚本生成的原文件");
const badPoints = () => invalid("points.ply 不是有效的点云，请上传建图脚本生成的原文件");
const count = (value: unknown, least: number, most: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= least && value <= most;

/** Calls check with whole records of the given width, a few megabytes at a time. */
async function scan(read: RangeReader, start: number, bytes: number, width: number, check: (view: DataView, records: number) => void) {
  const step = Math.floor(BLOCK / width) * width;
  for (let offset = 0; offset < bytes; offset += step) {
    const length = Math.min(step, bytes - offset);
    const block = await read(start + offset, start + offset + length);
    if (block.length !== length) throw new Error("Short read from VPS storage");
    check(new DataView(block.buffer, block.byteOffset, length), length / width);
  }
}

export async function checkIndexFile(size: number, read: RangeReader): Promise<{ imageCount: number; pointCount: number }> {
  if (!count(size, 2 * PAGE, VPS_INDEX_BYTES)) throw badIndex();
  const head = await read(0, PAGE);
  if (head.length !== PAGE || new TextDecoder("latin1").decode(head.subarray(0, 8)) !== MAGIC) throw badIndex();
  const length = new DataView(head.buffer, head.byteOffset, PAGE).getUint32(8, true);
  if (length > PAGE - 12) throw badIndex();
  let info: unknown;
  try {
    info = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(head.subarray(12, 12 + length)));
  } catch {
    throw badIndex();
  }
  const arrays = (info as { arrays?: Record<string, { dtype?: unknown; shape?: unknown; offset?: unknown }> } | null)?.arrays;
  if (!info || typeof info !== "object" || !arrays || typeof arrays !== "object" || Object.keys(arrays).length !== ARRAYS.length) throw badIndex();
  const shapes: Record<string, number[]> = {};
  const offsets: Record<string, number> = {};
  let offset = PAGE;
  for (const [name, dtype, width] of ARRAYS) {
    const array = arrays[name];
    const shape = array?.shape;
    if (!array || array.dtype !== dtype || array.offset !== offset || !Array.isArray(shape) || !shape.every((n) => count(n, 0, size))) throw badIndex();
    const bytes = (shape as number[]).reduce((product, n) => product * n, width);
    if (!count(bytes, 0, size)) throw badIndex();
    shapes[name] = shape as number[];
    offsets[name] = offset;
    offset += Math.ceil(bytes / PAGE) * PAGE;
  }
  const { size: declared, imageCount, pointCount } = info as { size?: unknown; imageCount?: unknown; pointCount?: unknown };
  const [words, features] = shapes.words;
  const observations = shapes.points[0];
  const same = (shape: number[], expected: number[]) => shape.length === expected.length && shape.every((n, i) => n === expected[i]);
  if (offset !== size || declared !== size || !count(imageCount, 1, size) || !count(pointCount, 1, size) || !count(observations, 1, size)
    || shapes.words.length !== 2 || !count(words, 1, 4096) || features !== 128
    || !same(shapes.xyz, [pointCount, 3]) || !same(shapes.starts, [imageCount + 1])
    || !same(shapes.vlad, [imageCount, words * 128]) || !same(shapes.points, [observations]) || !same(shapes.descriptors, [observations, 128]))
    throw badIndex();

  await scan(read, offsets.words, words * 128 * 4, 4, (view, records) => {
    for (let i = 0; i < records; i++) if (!Number.isFinite(view.getFloat32(i * 4, true))) throw badIndex();
  });
  await scan(read, offsets.xyz, pointCount * 24, 8, (view, records) => {
    for (let i = 0; i < records; i++) if (!(Math.abs(view.getFloat64(i * 8, true)) <= 1e6)) throw badIndex();
  });
  // Each picture owns a run of observations. The runs follow each other and cover all of them.
  let previous = BigInt(0), first = true;
  await scan(read, offsets.starts, (imageCount + 1) * 8, 8, (view, records) => {
    for (let i = 0; i < records; i++) {
      const value = view.getBigInt64(i * 8, true);
      if (first ? value !== BigInt(0) : value < previous) throw badIndex();
      previous = value;
      first = false;
    }
  });
  if (previous !== BigInt(observations)) throw badIndex();
  await scan(read, offsets.points, observations * 4, 4, (view, records) => {
    for (let i = 0; i < records; i++) if (view.getUint32(i * 4, true) >= pointCount) throw badIndex();
  });
  return { imageCount, pointCount };
}

/** The same header the import service writes and the editor expects, byte for byte. */
export const pointsHeader = (points: number) =>
  ["ply", "format binary_little_endian 1.0", `element vertex ${points}`, "property float x", "property float y", "property float z",
    "property uchar red", "property uchar green", "property uchar blue", "end_header", ""].join("\n");

export async function checkPointsFile(size: number, read: RangeReader): Promise<{ pointCount: number }> {
  const start = new TextDecoder("latin1").decode(await read(0, Math.min(size, 256)));
  const points = Number(/^ply\nformat binary_little_endian 1\.0\nelement vertex ([1-9]\d{0,6})\n/.exec(start)?.[1]);
  if (!count(points, 1, VPS_PREVIEW_POINTS)) throw badPoints();
  const header = pointsHeader(points);
  if (!start.startsWith(header) || size !== header.length + points * 15) throw badPoints();
  await scan(read, header.length, points * 15, 15, (view, records) => {
    for (let i = 0; i < records * 15; i += 15)
      if (!Number.isFinite(view.getFloat32(i, true)) || !Number.isFinite(view.getFloat32(i + 4, true)) || !Number.isFinite(view.getFloat32(i + 8, true))) throw badPoints();
  });
  return { pointCount: points };
}
