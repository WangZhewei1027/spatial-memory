import { CubeUVReflectionMapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat } from 'three';
import { inflateSync } from 'three/addons/libs/fflate.module.js';
import { packed } from './studio-data.js';
import { decodeLevels, STUDIO_HEIGHT, STUDIO_WIDTH } from './studio-codec.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** WeChat has no global atob. */
function decodeBase64(text) {
  const length = text.endsWith('==') ? text.length - 2 : text.endsWith('=') ? text.length - 1 : text.length;
  const bytes = new Uint8Array(length * 3 >> 2);
  for (let i = 0, buffer = 0, bits = 0, offset = 0; i < length; i++) {
    buffer = buffer << 6 | ALPHABET.indexOf(text[i]); bits += 6;
    if (bits >= 8) { bits -= 8; bytes[offset++] = buffer >> bits & 255; }
  }
  return bytes;
}

let pixels;
function studioPixels() {
  if (pixels) return pixels;
  const bytes = inflateSync(decodeBase64(packed));
  // Residuals are little-endian on disk; read them explicitly rather than aliasing.
  const residuals = Uint16Array.from({ length: bytes.length / 2 }, (_, i) => bytes[i * 2] | bytes[i * 2 + 1] << 8);
  const luminance = decodeLevels(residuals), one = DataUtils.toHalfFloat(1);
  pixels = new Uint16Array(luminance.length * 4);
  for (let i = 0; i < luminance.length; i++) {
    pixels.fill(DataUtils.toHalfFloat(luminance[i]), i * 4, i * 4 + 3);
    pixels[i * 4 + 3] = one;
  }
  return pixels;
}

/**
 * Prefiltered RoomEnvironment. Sampling a half-float texture is core WebGL 2, while
 * rendering to one is optional and fails silently on some phones.
 */
export function createStudioEnvironment() {
  const texture = new DataTexture(studioPixels(), STUDIO_WIDTH, STUDIO_HEIGHT, RGBAFormat, HalfFloatType, CubeUVReflectionMapping);
  texture.name = 'studio-environment';
  texture.minFilter = texture.magFilter = LinearFilter; texture.generateMipmaps = false; texture.needsUpdate = true;
  return texture;
}
