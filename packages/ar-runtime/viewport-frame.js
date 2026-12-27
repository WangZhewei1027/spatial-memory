const TRANSPARENT = new Float32Array(4);
const EMPTY_PIXEL = new Uint8Array(4);

// The shared renderer has drawn the native camera background but no virtual content yet.
// Sampling the displayed viewport keeps the camera's crop and rotation identical to its projection.
export class ViewportFrameReader {
  constructor(gl, { cameraName = 'AR' } = {}) {
    this.gl = gl;
    this.cameraName = cameraName;
    this.asyncRead = typeof gl.getBufferSubData === 'function' && typeof gl.clientWaitSync === 'function';
  }

  allocate(width, height) {
    if (this.width === width && this.height === height) return;
    this.dispose();
    const gl = this.gl;
    this.width = width;
    this.height = height;
    this.target = gl.createFramebuffer();
    this.color = gl.createRenderbuffer();
    if (!this.target || !this.color) throw new Error('无法分配 VPS 采样画布');
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.color);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.color);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error('VPS 相机采样画布不完整');
  }

  begin(sourceWidth, sourceHeight) {
    const gl = this.gl;
    const scale = Math.min(1, 640 / Math.max(sourceWidth, sourceHeight));
    const width = Math.round(sourceWidth * scale), height = Math.round(sourceHeight * scale);
    try {
      this.allocate(width, height);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.target);
      // A failed GL command can leave old pixels in place without throwing. Invalidate
      // both destinations before reuse. Every valid camera pixel has opaque alpha.
      if (gl.clearBufferfv) gl.clearBufferfv(gl.COLOR, 0, TRANSPARENT);
      else {
        // Some native bridges only implement the WebGL 1 clear. Three's reset
        // after drawing the background also leaves the clear color transparent.
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      // Bottom row of the readback should be the FIRST (top) row of the uploaded photo.
      gl.blitFramebuffer(0, 0, sourceWidth, sourceHeight, 0, height, width, 0, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.target);
      if (this.asyncRead) {
        try {
          if (!this.pack) {
            this.pack = gl.createBuffer();
            if (!this.pack) throw new Error('GPU readback buffer unavailable');
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pack);
            gl.bufferData(gl.PIXEL_PACK_BUFFER, width * height * 4, gl.STREAM_READ);
          } else {
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pack);
            gl.bufferSubData(gl.PIXEL_PACK_BUFFER, 0, EMPTY_PIXEL);
          }
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
          this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          if (!this.fence) throw new Error('GPU fence unavailable');
          gl.flush();
          this.submittedAt = Date.now();
          return null;
        } catch (_) {
          // Some WeChat GPU backends only expose the typed-array readPixels overload.
          this.asyncRead = false;
          this.cancel();
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        }
      }
      return this.readNow();
    } finally {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  readNow() {
    const gl = this.gl;
    const bytes = new Uint8Array(this.width * this.height * 4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.target);
    try {
      gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      if (!bytes[3]) throw new Error(`设备无法读取 ${this.cameraName} 相机画面`);
      return bytes.buffer;
    } finally { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); }
  }

  poll() {
    const gl = this.gl;
    try {
      const state = gl.clientWaitSync(this.fence, 0, 0);
      if (state === gl.TIMEOUT_EXPIRED && Date.now() - this.submittedAt < 500) return null;
      if (state !== gl.CONDITION_SATISFIED && state !== gl.ALREADY_SIGNALED)
        throw new Error('GPU readback unavailable');
      const bytes = new Uint8Array(this.width * this.height * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pack);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
      // Native bridges may reject this overload via GL error instead of a JS exception.
      // The camera background and its clear color both draw with opaque alpha.
      if (!bytes[3]) throw new Error('GPU readback returned no pixels');
      this.cancel();
      return bytes.buffer;
    } catch (_) {
      this.asyncRead = false;
      this.cancel();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return this.readNow();
    } finally { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); }
  }

  cancel() {
    if (this.fence) this.gl.deleteSync(this.fence);
    this.fence = null;
  }

  dispose() {
    this.cancel();
    const gl = this.gl;
    if (this.pack) gl.deleteBuffer(this.pack);
    if (this.color) gl.deleteRenderbuffer(this.color);
    if (this.target) gl.deleteFramebuffer(this.target);
    this.pack = this.color = this.target = null;
    this.width = this.height = 0;
  }
}
