/** Moving a map in the editor and the numbers phones compute with are the same thing. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adjustVpsCalibration, mapPointWriter, parseVpsBuildStatus, parseVpsCalibration, sameVpsCalibration,
  vpsCalibrationAt, vpsPlacement, VPS_IDENTITY, type VpsAdjustment, type VpsCalibration, type VpsVec3,
} from "../lib/vps/contracts";

const points: VpsVec3[] = [[0, 0, 0], [1, 2, 3], [-4.5, 0.25, 7], [12, -3, -0.5]];
const place = (calibration: VpsCalibration, p: VpsVec3) => { const out: VpsVec3 = [0, 0, 0]; mapPointWriter(calibration)(p[0], p[1], p[2], out, 0); return out; };
const rotate = ([x, y, z, w]: VpsAdjustment["quaternion"], [a, b, c]: VpsVec3): VpsVec3 => {
  // v + 2w(q × v) + 2 q × (q × v)
  const cx = y * c - z * b, cy = z * a - x * c, cz = x * b - y * a;
  return [a + 2 * (w * cx + y * cz - z * cy), b + 2 * (w * cy + z * cx - x * cz), c + 2 * (w * cz + x * cy - y * cx)];
};
const moved = (m: VpsAdjustment, p: VpsVec3) => rotate(m.quaternion, p).map((value, i) => m.scale * value + m.position[i]) as VpsVec3;
const close = (a: VpsVec3, b: VpsVec3, message: string) => a.forEach((value, i) => assert.ok(Math.abs(value - b[i]) < 1e-9, `${message}: ${a} vs ${b}`));
const calibrations = [
  VPS_IDENTITY,
  parseVpsCalibration({ origin: [1, -2, 0.5], up: [0, 0, 1], xAxis: [1, 0, 0], metersPerUnit: 0.37 })!,
  parseVpsCalibration({ origin: [3, 4, 5], up: [0.1, 0.9, -0.3], xAxis: [-0.6, 0.2, 0.8], metersPerUnit: 2.4 })!,
  parseVpsCalibration({ origin: [0, 0, 0], up: [0, -1, 0], xAxis: [-1, 0, 0], metersPerUnit: 1 })!,
  parseVpsCalibration({ origin: [0, 1, 0], up: [0, 1, 0], xAxis: [0, 0, -1], metersPerUnit: 1 })!,
  parseVpsCalibration({ origin: [2, 0, 0], up: [1, 0, 0], xAxis: [0, -1, 0], metersPerUnit: 5 })!,
];
const half = Math.SQRT1_2;
const moves: VpsAdjustment[] = [
  { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: 1 },
  { position: [1, 2, -3], quaternion: [0, half, 0, half], scale: 1.05 },
  { position: [-0.4, 0, 9], quaternion: [0.5, -0.5, 0.5, 0.5], scale: 0.2 },
  { position: [0, 0, 0], quaternion: [0.3, 0.1, -0.2, 0.9], scale: 3 },
];

test("a placement and its calibration put every point in the same spot", () => {
  for (const calibration of calibrations) {
    const placement = vpsPlacement(calibration);
    assert.ok(Math.abs(Math.hypot(...placement.quaternion) - 1) < 1e-12);
    for (const p of points) close(moved(placement, p), place(calibration, p), "placement");
    const back = vpsCalibrationAt(placement)!;
    for (const p of points) close(place(back, p), place(calibration, p), "round trip");
  }
});

test("moving, turning and resizing the map changes the calibration by exactly that move", () => {
  for (const calibration of calibrations) for (const raw of moves) {
    const norm = Math.hypot(...raw.quaternion);
    const move = { ...raw, quaternion: raw.quaternion.map((value) => value / norm) as VpsAdjustment["quaternion"] };
    const next = adjustVpsCalibration(calibration, raw)!;
    for (const p of points) close(place(next, p), moved(move, place(calibration, p)), "adjusted");
    assert.ok(Math.abs(next.metersPerUnit - calibration.metersPerUnit * raw.scale) < 1e-12, "the scale phones use follows the resize");
  }
  assert.equal(adjustVpsCalibration(VPS_IDENTITY, { position: [0, 0, 0], quaternion: [0, 0, 0, 0], scale: 1 }), null);
  assert.equal(adjustVpsCalibration(VPS_IDENTITY, { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: 0 }), null);
  assert.equal(adjustVpsCalibration(VPS_IDENTITY, { position: [NaN, 0, 0], quaternion: [0, 0, 0, 1], scale: 1 }), null);
});

test("a calibration that went through JSON is still the same one, a changed one is not", () => {
  const calibration = calibrations[2];
  assert.ok(sameVpsCalibration(calibration, JSON.parse(JSON.stringify(calibration))));
  assert.ok(!sameVpsCalibration(calibration, { ...calibration, metersPerUnit: calibration.metersPerUnit * 1.0001 }));
  assert.ok(!sameVpsCalibration(calibration, { ...calibration, origin: [3, 4, 5.001] }));
});

test("only known fields of a build report are kept", () => {
  const report = { state: "running", step: 4, steps: 9, stage: "sparse", progress: 0.2, attempt: "a", startedAt: "2026-12-24T01:00:00Z", updatedAt: "nonsense",
    issues: [{ level: "warn", message: "m", tip: "t", extra: 1 }, { level: "other", message: "x" }, "text"], secret: "x" };
  assert.deepEqual(parseVpsBuildStatus(report), { attempt: "a", state: "running", step: 4, steps: 9, stage: "sparse", progress: 0.2,
    startedAt: "2026-12-24T01:00:00Z", updatedAt: null, issues: [{ level: "warn", message: "m", tip: "t" }], result: null });
  assert.equal(parseVpsBuildStatus({ ...report, state: "done" }), null);
  assert.equal(parseVpsBuildStatus({ ...report, state: "ready" }), null, "a finished map needs its counts");
  assert.equal(parseVpsBuildStatus({ ...report, state: "ready", result: { pointCount: 5, imageCount: 0 } }), null);
  assert.deepEqual(parseVpsBuildStatus({ ...report, state: "ready", progress: 7, result: { pointCount: 5, imageCount: 2, areaMeters: [3, "x"] } })?.result,
    { pointCount: 5, imageCount: 2, areaMeters: null, ceilingMeters: null, scaleSource: null, tests: null, located: null });
  assert.equal(parseVpsBuildStatus({ ...report, state: "ready", progress: 7, result: { pointCount: 5, imageCount: 2 } })?.progress, 1);
});
