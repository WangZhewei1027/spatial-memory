import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace } from 'three';

const FONT_PIXELS = 96, PADDING = 24, MAX_SIZE = 4096;

/**
 * Rasterize spatial text into a texture. The host supplies an empty 2D canvas; it is
 * released before returning. Returns the plane height in metres for `text.width`.
 */
export function createTextTexture(canvas, text) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas text rendering is unavailable');
  const font = `500 ${FONT_PIXELS}px system-ui, sans-serif`;
  const rawWidth = Math.max(FONT_PIXELS, text.width / text.fontSize * FONT_PIXELS);
  context.font = font;
  const lines = [];
  for (const paragraph of text.content.split('\n')) {
    let line = '';
    for (const character of paragraph) {
      if (line && context.measureText(line + character).width > rawWidth - PADDING * 2) { lines.push(line); line = ''; }
      line += character;
    }
    lines.push(line);
  }
  const lineHeight = FONT_PIXELS * 1.35, rawHeight = lines.length * lineHeight + PADDING * 2;
  const density = Math.min(1, MAX_SIZE / rawWidth, MAX_SIZE / rawHeight);
  canvas.width = Math.max(1, Math.ceil(rawWidth * density)); canvas.height = Math.max(1, Math.ceil(rawHeight * density));
  // Resizing resets the context.
  context.scale(density, density); context.font = font; context.textBaseline = 'middle'; context.textAlign = text.align;
  if (text.backgroundColor) { context.fillStyle = text.backgroundColor; context.fillRect(0, 0, rawWidth, rawHeight); }
  context.fillStyle = text.color;
  const x = text.align === 'left' ? PADDING : text.align === 'right' ? rawWidth - PADDING : rawWidth / 2;
  lines.forEach((line, index) => context.fillText(line, x, PADDING + lineHeight * (index + 0.5)));
  const { width, height } = canvas, pixels = new Uint8Array(context.getImageData(0, 0, width, height).data);
  // Clear texels are black. Filtering would blend that into every glyph edge as a dark halo.
  const [r, g, b] = [1, 3, 5].map(index => parseInt(text.color.slice(index, index + 2), 16));
  for (let i = 0; i < pixels.length; i += 4) if (!pixels[i + 3]) { pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b; }
  const texture = new DataTexture(pixels, width, height, RGBAFormat);
  texture.colorSpace = SRGBColorSpace; texture.flipY = true;
  texture.magFilter = LinearFilter; texture.minFilter = LinearMipmapLinearFilter; texture.generateMipmaps = true;
  texture.needsUpdate = true;
  canvas.width = canvas.height = 1;
  return { texture, height: rawHeight / rawWidth * text.width };
}
