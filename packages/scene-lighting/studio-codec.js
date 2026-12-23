/** Layout of a PMREM generated from 128 px cube faces (Three's CubeUV atlas). */
export const STUDIO_WIDTH = 384, STUDIO_HEIGHT = 512;
// Luminance is stored on a log2 scale, 32 steps per stop: at most 1.1% error, below
// one 8-bit output level. Level 0 is an unused atlas texel.
const STEPS = 32, STOPS = 8;

function predict(levels, x, y) {
  const i = y * STUDIO_WIDTH + x;
  const left = x ? levels[i - 1] : 0, up = y ? levels[i - STUDIO_WIDTH] : 0, corner = x && y ? levels[i - STUDIO_WIDTH - 1] : 0;
  const low = Math.min(left, up), high = Math.max(left, up);
  return corner >= high ? low : corner <= low ? high : left + up - corner;
}

export function encodeLevels(luminance) {
  const levels = Int32Array.from(luminance, value => value > 0 ? Math.max(1, Math.round((Math.log2(value) + STOPS) * STEPS) + 1) : 0);
  const residuals = new Uint16Array(levels.length);
  for (let y = 0; y < STUDIO_HEIGHT; y++) for (let x = 0; x < STUDIO_WIDTH; x++) {
    const i = y * STUDIO_WIDTH + x, delta = levels[i] - predict(levels, x, y);
    residuals[i] = delta >= 0 ? delta * 2 : -delta * 2 - 1;
  }
  return residuals;
}

export function decodeLevels(residuals) {
  const levels = new Int32Array(residuals.length), luminance = new Float32Array(residuals.length);
  for (let y = 0; y < STUDIO_HEIGHT; y++) for (let x = 0; x < STUDIO_WIDTH; x++) {
    const i = y * STUDIO_WIDTH + x, code = residuals[i];
    const level = levels[i] = predict(levels, x, y) + (code & 1 ? -(code + 1) / 2 : code / 2);
    luminance[i] = level ? 2 ** ((level - 1) / STEPS - STOPS) : 0;
  }
  return luminance;
}
