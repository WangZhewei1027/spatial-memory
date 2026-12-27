const { locateSceneVpsFrame } = require("#host/backend");
const { captureQueryCamera, mapFromScene, alignScene } = require("../vps-pose");
const { ViewportFrameReader } = require("#host/viewport-frame");
const { VpsCorrection } = require("./vps-correction");
const MAX_FIX_AGE_MS = 6000;

// Owns one map/version for the lifetime of a QR scene. The ARRuntime tick is
// after the camera background and before world layers draw any content.
class SceneVps {
  constructor(host, binding) {
    this.host = host;
    this.sceneToMap = mapFromScene(binding.calibration);
    if (!this.sceneToMap || typeof binding.versionId !== "string" || !binding.versionId)
      throw new Error("场景的 VPS 地图标定无效");
    if (host.data.simulatedCamera) throw new Error("请在现场使用手机相机定位此场景");
    this.versionId = binding.versionId;
    this.metersPerUnit = binding.calibration.metersPerUnit;
    this.reader = new ViewportFrameReader(host._runtime.gl);
    this.correction = new VpsCorrection();
    this.nextProbeAt = 0;
  }

  tick(now) {
    if (this.stopped) return;
    const { camera, canvas } = this.host._runtime;
    if (this.rebase) {
      // A restarted native tracker may assign a new world origin. Keep the
      // last visible camera-relative placement as the start of the slide.
      const root = this.host._mountedScenePreviewPlayer?.root;
      if (root && this.lastCamera) {
        root.applyMatrix4(camera.matrixWorld.clone().multiply(this.lastCamera.invert()));
        root.scale.setScalar(1);
        root.quaternion.normalize();
      }
      this.rebase = false;
    }
    if (this.lastCamera) this.lastCamera.copy(camera.matrixWorld);
    else this.lastCamera = camera.matrixWorld.clone();
    this.correction.tick(now);
    if (this.request || now < this.nextProbeAt) return;
    let data;
    try {
      if (this.capture) {
        data = this.reader.poll();
      } else {
        // GPU readback can complete on a later frame. Copy the pose and
        // projection before starting it, while they still match these pixels.
        this.capture = { pose: camera.matrixWorld.toArray(), projection: camera.projectionMatrix.toArray(), at: now };
        data = this.reader.begin(canvas.width, canvas.height);
      }
      if (!data) return;
      const { width, height } = this.reader;
      const capture = captureQueryCamera(this.capture.pose, this.capture.projection, width, height);
      const at = this.capture.at;
      this.capture = null;
      if (!capture) { this.correction.miss(); this.nextProbeAt = now + 1200; return; }
      void this.query({ width, height, data }, { ...capture, at, width, height });
    } catch (error) {
      this.fail(error.message || "无法读取定位所需的相机帧");
    }
  }

  async query(frame, capture) {
    const request = this.request = {};
    const host = this.host, sentAt = Date.now();
    let interval = 1200;
    let confirm = false;
    try {
      let candidate;
      const pose = await locateSceneVpsFrame(host.data.sceneId, host.data.sceneOrganizationId, this.versionId,
        frame, capture.intrinsics, task => { request.task = task; }, !!this.anchored, fit => { candidate = fit; });
      if (!this.current(request)) return;
      const now = Date.now();
      if (!pose || !host._arReady || now - capture.at > MAX_FIX_AGE_MS) {
        this.correction.miss();
        return;
      }
      const align = rows => alignScene(this.sceneToMap, this.metersPerUnit, rows, capture.worldFromCamera);
      const rootMatrix = align(pose);
      if (!rootMatrix) { this.correction.miss(); return; }
      const fitted = candidate && align(candidate.map_from_camera);
      let player = host._mountedScenePreviewPlayer;
      const decision = this.correction.accept(player?.root, rootMatrix, capture, now,
        fitted && { scale: candidate.scale, matrix: fitted });
      confirm = decision === "confirm";
      if (decision !== "accepted") return;
      if (!player) {
        player = host._scenePreviewPlayer;
        if (!player) return;
        host._scenePreviewPlayer = null;
        host._scenePreviewPlaced = host._mountScenePlayer(host._scenePreviewAsset, player, rootMatrix);
        if (!host._scenePreviewPlaced) { this.fail("场景放置失败，请重试"); return; }
      } else {
        player.root.visible = true;
        if (this.resumePlayback) player.play();
      }
      this.resumePlayback = false;
      this.anchored = true;
      if (host._scenePreviewState !== "ready") host._scenePreviewStatus("ready", "");
    } catch (error) {
      if (!this.current(request)) return;
      this.correction.miss();
      if ([400, 401, 403, 404, 409, 422, 426].includes(error.statusCode)) this.fail(error.message);
      else if (!this.anchored) host._scenePreviewStatus("localizing", error.message || "正在重试定位…");
      if (error.statusCode === 429 || error.statusCode === 503) interval = 2000;
    } finally {
      if (this.request === request) {
        this.request = null;
        // SLAM holds the scene between corrections. A slow answer means a busy server, so ask it less often.
        if (confirm) interval = 600;
        else if (this.anchored) interval = Math.min(20000, Math.max(4500, 6 * (Date.now() - sentAt)));
        // Phones that scanned together would otherwise keep arriving together.
        this.nextProbeAt = Date.now() + interval * (1 + Math.random() * 0.3);
      }
    }
  }

  current(request) {
    return this.request === request && this.host._isAssetPlacementCurrent(this.host._scenePreviewAsset);
  }

  trackingChanged(valid) {
    clearTimeout(this.gapTimer);
    if (valid || this.stopped) return;
    // VK sometimes omits a single viewport while the native tracker remains
    // valid. Sustained gaps and native tracking loss invalidate absolute poses.
    if (this.host._runtime.session.isTracking()) {
      this.gapTimer = setTimeout(() => this.trackingLost(), 400);
    } else this.trackingLost();
  }

  trackingLost() {
    this.resetProbe();
    this.anchored = false;
    const player = this.host._mountedScenePreviewPlayer;
    if (player) {
      this.rebase = true;
      player.root.visible = false;
      if (player.state === "playing") {
        this.resumePlayback = true;
        player.pause();
      }
    }
    this.host._scenePreviewStatus("localizing", "请重新环顾场地，恢复定位…");
  }

  resetProbe() {
    clearTimeout(this.gapTimer);
    const task = this.request?.task;
    this.request = this.capture = null;
    this.correction.reset();
    task?.abort();
    this.reader.cancel();
    this.nextProbeAt = 0;
  }

  fail(message) {
    this.dispose();
    const player = this.host._mountedScenePreviewPlayer;
    if (player) { player.root.visible = false; player.pause(); }
    this.host._scenePreviewStatus("error", message);
  }

  dispose() {
    if (this.stopped) return;
    this.stopped = true;
    this.resetProbe();
    this.reader.dispose();
  }
}

module.exports = { SceneVps };
