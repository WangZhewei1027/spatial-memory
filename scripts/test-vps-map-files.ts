/** A map uploaded as finished files is read by phones and the editor as it is, so everything in it is checked first. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkIndexFile, checkPointsFile, pointsHeader, type RangeReader } from "../lib/vps/map-files";
import { VPS_INDEX_BYTES } from "../lib/vps/contracts";
import { sampleIndex as index, samplePoints as points } from "./test-support/vps-map-files";

const PAGE = 4096;
const reader = (bytes: Uint8Array): RangeReader => async (start, end) => bytes.subarray(start, end);
const refused = (work: Promise<unknown>, file: string) => assert.rejects(work, (error: Error) => error.message.startsWith(file), file);

test("a genuine index passes and reports what it holds", async () => {
  const bytes = index();
  assert.deepEqual(await checkIndexFile(bytes.length, reader(bytes)), { imageCount: 3, pointCount: 5 });
});

test("a large local index fits the 1.5 GB limit and is checked in bounded reads", async () => {
  assert.equal(VPS_INDEX_BYTES, 1_500_000_000);
  // Simulate a 1.49 GB index without allocating its descriptors. All extra observations reference point zero.
  const count = 11_300_000;
  let size = 0, pointsStart = 0;
  const prefix = index(({ arrays, info, view }) => {
    pointsStart = arrays.points.offset;
    arrays.points.shape = [count];
    arrays.descriptors.offset = pointsStart + Math.ceil(count * 4 / PAGE) * PAGE;
    arrays.descriptors.shape = [count, 128];
    size = arrays.descriptors.offset + Math.ceil(count * 128 / PAGE) * PAGE;
    info.size = size;
    view.setBigInt64(arrays.starts.offset + 24, BigInt(count), true);
  });
  assert.ok(size > 1_490_000_000 && size <= VPS_INDEX_BYTES);
  const checked = await checkIndexFile(size, async (start, end) => {
    assert.ok(end - start <= (4 << 20));
    return start >= pointsStart ? new Uint8Array(end - start) : prefix.subarray(start, end);
  });
  assert.deepEqual(checked, { imageCount: 3, pointCount: 5 });
  await refused(checkIndexFile(1_500_000_001, async () => assert.fail("oversize index was read")), "index.bin");
});

test("an index that points outside itself or outside the map is refused", async () => {
  const broken: [string, Uint8Array][] = [
    ["another kind of file", index().fill(0, 0, 8)],
    ["a header that claims more than its page", (() => { const b = index(); new DataView(b.buffer).setUint32(8, 5000, true); return b; })()],
    ["a header that is not JSON", (() => { const b = index(); b[12] = 0x21; return b; })()],
    ["a different number type", index(({ arrays }) => { arrays.points.dtype = "<u8"; })],
    ["an object type", index(({ arrays }) => { arrays.words.dtype = "O"; })],
    ["an array that starts elsewhere", index(({ arrays }) => { arrays.descriptors.offset += PAGE; })],
    ["an array larger than the file", index(({ arrays }) => { arrays.descriptors.shape = [7_000_000, 128]; })],
    ["an extra array", index(({ arrays }) => { arrays.more = { dtype: "|u1", shape: [1], offset: PAGE }; })],
    ["a missing array", index(({ arrays }) => { delete arrays.vlad; })],
    ["a wrong total size", index(({ info }) => { info.size = Number(info.size) + PAGE; })],
    ["more pictures than rows", index(({ info }) => { info.imageCount = 4; })],
    ["more points than coordinates", index(({ info }) => { info.pointCount = 6; })],
    ["no pictures", index(({ info, arrays }) => { info.imageCount = 0; arrays.starts.shape = [1]; arrays.vlad.shape = [0, 256]; })],
    ["descriptors of another length", index(({ arrays }) => { arrays.descriptors.shape = [7, 64]; })],
    ["an observation of a point that does not exist", index(({ arrays, view }) => view.setUint32(arrays.points.offset + 6 * 4, 5, true))],
    ["runs of observations that go backwards", index(({ arrays, view }) => view.setBigInt64(arrays.starts.offset + 8, BigInt(8), true))],
    ["runs that do not start at zero", index(({ arrays, view }) => view.setBigInt64(arrays.starts.offset, BigInt(1), true))],
    ["runs that stop short of the last observation", index(({ arrays, view }) => view.setBigInt64(arrays.starts.offset + 24, BigInt(6), true))],
    ["a negative run", index(({ arrays, view }) => view.setBigInt64(arrays.starts.offset + 8, BigInt(-1), true))],
    ["a point that is not a number", index(({ arrays, view }) => view.setFloat64(arrays.xyz.offset + 14 * 8, NaN, true))],
    ["a point a thousand kilometers away", index(({ arrays, view }) => view.setFloat64(arrays.xyz.offset, 1e7, true))],
    ["a word that is not a number", index(({ arrays, view }) => view.setFloat32(arrays.words.offset + 255 * 4, Infinity, true))],
  ];
  for (const [what, bytes] of broken) await refused(checkIndexFile(bytes.length, reader(bytes)), "index.bin").catch((error) => { throw new Error(`accepted ${what}`, { cause: error }); });
  const whole = index();
  await refused(checkIndexFile(whole.length - PAGE, reader(whole.subarray(0, whole.length - PAGE))), "index.bin");
  await refused(checkIndexFile(VPS_INDEX_BYTES + 1, reader(whole)), "index.bin");
  await refused(checkIndexFile(100, reader(whole.subarray(0, 100))), "index.bin");
});

test("a genuine point cloud passes, also when it is read in several pieces", async () => {
  const small = points(4);
  assert.deepEqual(await checkPointsFile(small.length, reader(small)), { pointCount: 4 });
  const large = points(300_000);
  assert.ok(large.length > 4 << 20);
  assert.deepEqual(await checkPointsFile(large.length, reader(large)), { pointCount: 300_000 });
});

test("a point cloud the editor could not draw is refused", async () => {
  const double = pointsHeader(4).replace("property float x", "property double x");
  const broken: [string, Uint8Array][] = [
    ["text instead of a point cloud", new TextEncoder().encode("ply\nformat ascii 1.0\nelement vertex 1\n")],
    ["another layout", points(4, () => {}, double)],
    ["more points than the file holds", points(4).subarray(0, pointsHeader(4).length + 45)],
    ["bytes after the last point", (() => { const b = new Uint8Array(points(4).length + 1); b.set(points(4)); return b; })()],
    ["no points", points(0)],
    ["a count written with a leading zero", points(4, () => {}, pointsHeader(4).replace("vertex 4", "vertex 04"))],
    ["five million points", new TextEncoder().encode(pointsHeader(5_000_000))],
    ["a coordinate that is not a number", points(4, (view, start) => view.setFloat32(start + 3 * 15 + 8, NaN, true))],
    ["a coordinate that is not a number in a later piece", points(300_000, (view, start) => view.setFloat32(start + 299_999 * 15 + 4, Infinity, true))],
  ];
  for (const [what, bytes] of broken) await refused(checkPointsFile(bytes.length, reader(bytes)), "points.ply").catch((error) => { throw new Error(`accepted ${what}`, { cause: error }); });
});
