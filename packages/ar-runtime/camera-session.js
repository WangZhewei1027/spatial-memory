// Owns exactly one camera session of the platform's AR engine. The engine is reached
// through an object shaped like WeChat's VisionKit v2: `api.createVKSession()` returns a
// session with start, getVKFrame, hitTest, state and its own requestAnimationFrame.
// VisionKit is used directly; 8th Wall and ARKit are adapted to that shape by their hosts.
//
// Generation guards make late start/RAF callbacks harmless after hide, retry, or unload.
// The metric SLAM session can opt into horizontal hits without the lab mode's anchor
// event subscriptions.
export class CameraSessionController {
  constructor({
    api, gl, size, onFrame, onState, onAnchors,
    now = Date.now, maxFps = 30, mode = 'plane', planeHitTest = false,
    // What the user is told the engine is called, e.g. "VisionKit", "ARKit", "8th Wall".
    name = 'AR', metricName = name, shouldRetryV1,
    describeStartError = error => `${error?.errMsg || error?.message || `${name} 启动失败`}`,
  }) {
    Object.assign(this, { api, gl, size, onFrame, onState, onAnchors, now, mode, planeHitTest, name, metricName, shouldRetryV1, describeStartError });
    // Bound camera rendering work independently of native recognition events.
    this.frameIntervalMs = maxFps > 0 ? 1000 / maxFps : 0;
    this.generation = 0;
    this.running = false;
    this.version = null;
  }
  start() {
    this.startSession('v2');
  }
  startSession(version) {
    // Release the previous camera and invalidate its callbacks before a retry.
    this.stop();
    this.anchorEvents = {};
    this.requestedVersion = version;
    const generation = this.generation;
    const current = () => generation === this.generation;
    const allowV1 = this.mode === 'slam' && !this.planeHitTest && !!this.shouldRetryV1;
    const retry = error => {
      if (!allowV1 || version !== 'v2' || (error != null && !this.shouldRetryV1(error))) return false;
      this.startSession('v1');
      return true;
    };
    try {
      if (typeof this.api?.createVKSession !== 'function') throw new Error(`当前环境没有 ${this.name}，请使用支持 AR 的客户端和设备`);
      // A capability probe can reject a working device. Check the actual version after start.
      const session = (this.session = this.api.createVKSession({
        version,
        // VisionKit exposes metric SLAM through the v2 plane configuration.
        track: { plane: { mode: 1, ...(this.mode === 'slam' && version === 'v2' ? { force: true } : {}) } },
        gl: this.gl,
      }));
      if (!session) {
        if (!retry()) this.fail(new Error(`${this.name} ${version} 未返回会话`));
        return;
      }
      this.listeners = (this.mode === 'slam' ? [] : ['addAnchors', 'updateAnchors', 'removeAnchors']).map(name => {
        const handler = anchors => {
          if (!current()) return;
          this.anchorEvents[name] = (this.anchorEvents[name] || 0) + 1;
          this.onAnchors?.(name, anchors);
        };
        session.on(name, handler);
        return [name, handler];
      });
      this.onState('starting');
      if (!current()) return;
      this.timer = setTimeout(() => {
        if (current()) this.fail(new Error(`${this.name} 启动超过 15 秒，请检查相机权限并重试`));
      }, 15000);
      session.start(error => {
        if (!current() || this.running) return;
        clearTimeout(this.timer);
        if (error) {
          if (!retry(error)) this.fail(new Error(this.describeStartError(error, version)));
          return;
        }
        // Older SDKs may omit the version. Never infer metric tracking from the request.
        if (session.version == null && retry()) return;
        this.version = session.version ?? (version === 'v1' ? 'v1' : null);
        const singlePlane = allowV1 && this.version === 'v1';
        if (this.mode === 'slam' && this.version !== 'v2' && !singlePlane) {
          this.fail(new Error(`当前设备未启用 ${this.metricName}，无法将内容固定在真实空间中`));
          return;
        }
        if ((this.planeHitTest || singlePlane) && typeof session.hitTest !== 'function') {
          this.fail(new Error(`当前设备无法检测 AR 平面，请使用支持 ${singlePlane ? this.name : this.metricName} 的真机`));
          return;
        }
        this.running = true;
        this.waitingForPlane = singlePlane;
        let nextPlaneCheck = 0;
        this.lastFrameAt = null;
        this.onState('running', this.trackingHint);
        if (!current()) return;
        const tick = () => {
          if (!current() || !this.running) return;
          this.raf = null;
          try {
            const now = this.now();
            const interval = this.frameIntervalMs;
            if (interval === 0 || this.lastFrameAt == null || now - this.lastFrameAt >= interval) {
              const delta = this.lastFrameAt == null ? interval : now - this.lastFrameAt;
              this.lastFrameAt = interval === 0 ? now : now - (delta % interval);
              const { width, height } = this.size();
              const start = this.now();
              const frame = session.getVKFrame(width, height);
              // V1 creates its single reference plane on the first successful hit.
              // Do not wait for a pose to do this, or reset the plane on later frames.
              if (frame && this.waitingForPlane && now >= nextPlaneCheck) {
                nextPlaneCheck = now + 200;
                if (session.hitTest(0.5, 0.5)?.length) this.waitingForPlane = false;
              }
              // Process native textures immediately; never retain a camera frame across ticks.
              this.onFrame(frame, { now, acquireMs: this.now() - start });
            }
          } catch (error) {
            this.fail(error);
            return;
          }
          if (current() && this.running) this.raf = session.requestAnimationFrame(tick);
        };
        this.raf = session.requestAnimationFrame(tick);
      });
    } catch (error) {
      if (!current()) return;
      if (!this.running && retry(error)) return;
      this.fail(error instanceof Error ? error : new Error(this.describeStartError(error, version)));
    }
  }
  fail(error) {
    this.stop();
    this.onState('error', error.message || String(error));
  }
  isTracking() {
    return this.running && !this.waitingForPlane && this.session?.state === 1;
  }
  get trackingHint() {
    return this.version === 'v1' ? '兼容模式下距离为估算值，请将镜头斜向下对准有纹理的地面' : undefined;
  }
  getDiagnostics() {
    return { running: this.running, mode: this.mode, sessionGeneration: this.generation,
      requestedVersion: this.requestedVersion, actualVersion: this.session?.version ?? null, state: this.session?.state ?? null,
      anchorEvents: { ...this.anchorEvents } };
  }
  hitTest(x = 0.5, y = 0.5) {
    if (!this.running || (this.mode !== 'plane' && !(this.planeHitTest && this.isTracking()))) return [];
    return this.session.hitTest(x, y) || [];
  }
  stop() {
    this.generation++;
    this.running = false;
    this.version = null;
    clearTimeout(this.timer);
    const session = this.session;
    this.session = null;
    if (session) {
      if (this.raf != null) { try { session.cancelAnimationFrame(this.raf); } catch (_) {} }
      for (const [name, handler] of this.listeners || []) { try { session.off(name, handler); } catch (_) {} }
      try { session.stop(); } catch (_) {}
      try { session.destroy(); } catch (_) {}
    }
    this.raf = null;
    this.listeners = [];
  }
}
