const { fetchScenePreview } = require("#host/backend");
const { visitorMessage } = require("#host/report-error");
const MAX_FRAME_GAP_MS = 250;

module.exports = {
  _scenePreviewStatus(state, message) {
    this._scenePreviewState = state;
    this.triggerEvent("scenestatus", { state, message });
  },
  _cancelScenePreview() {
    this._sceneVps?.dispose();
    this._sceneVps = null;
    this._scenePreviewRequest = (this._scenePreviewRequest || 0) + 1;
    this._scenePreviewPlayer?.dispose();
    this._scenePreviewPlayer = null;
    this._mountedScenePreviewPlayer = null;
    this._scenePreviewFrameAt = null;
    this._scenePreviewPlaced = false;
    this._scenePreviewState = null;
  },
  async _beginScenePreview() {
    this._cancelScenePreview();
    const request = this._scenePreviewRequest;
    const asset = { id: this.data.sceneId, file_type: "scene", _contentEpoch: this._contentEpoch, _layerCurrent: this._getRenderLayer?.("scene")?.capture() };
    this._allowedAssetIds.add(asset.id);
    this._scenePreviewAsset = asset;
    this._scenePreviewStatus("loading", "正在加载场景…");
    let player;
    try {
      const { statusCode, data } = await fetchScenePreview(asset.id, this.data.sceneOrganizationId, true);
      if (request !== this._scenePreviewRequest || !this._isAssetPlacementCurrent(asset)) return;
      if (statusCode !== 200) throw new Error(data?.error || "场景加载失败");
      if (data.vps != null && this._runtime?.session?.version === "v1")
        throw new Error("此场景需要真实距离才能对齐空间地图，当前设备的兼容模式无法定位");
      player = await this._loadScenePlayer(asset, data);
      if (request !== this._scenePreviewRequest || !this._isAssetPlacementCurrent(asset)) { player?.dispose(); return; }
      if (!player) { this._scenePreviewStatus("empty", "场景中还没有内容，请在管理端添加并保存"); return; }
      if (data.vps != null) {
        const { SceneVps } = require("./scene-vps");
        this._sceneVps = new SceneVps(this, data.vps);
      }
      this._scenePreviewPlayer = player;
      if (this._sceneVps) {
        this._scenePreviewStatus("localizing", "请环顾场地，正在匹配空间地图…");
        return;
      }
      this._scenePreviewStatus("tracking", this._runtime?.session?.trackingHint || "请缓慢左右移动手机，等待空间定位就绪…");
    } catch (error) {
      player?.dispose();
      if (request === this._scenePreviewRequest && this._isAssetPlacementCurrent(asset))
        this._scenePreviewStatus("error", visitorMessage(error, "场景加载失败，请检查网络后重试"));
    }
  },
  // Unbound scenes wait for a tap. Map-bound scenes wait for an absolute fix.
  _tickScenePreview(now = Date.now()) {
    if (!this._arReady || this._retrievalPaused || this._disposed) return;
    if (this._sceneVps) { this._sceneVps.tick(now); return; }
    if (this._scenePreviewPlaced) return;
    this._scenePreviewFrameAt = now;
    if (this._scenePreviewPlayer && this._scenePreviewState !== "placeable")
      this._scenePreviewStatus("placeable", "点击放置场景");
  },
  placeScenePreview(now = Date.now()) {
    if (this._sceneVps || !this._scenePreviewMode || !this._arReady || this._retrievalPaused || this._disposed || this._scenePreviewPlaced || !this._scenePreviewPlayer) return false;
    // Reject a click against an old camera pose after tracking has stopped.
    if (this._scenePreviewFrameAt === null || now - this._scenePreviewFrameAt > MAX_FRAME_GAP_MS) {
      this._scenePreviewStatus("tracking", this._runtime?.session?.trackingHint || "请缓慢左右移动手机，等待空间定位恢复…");
      return false;
    }
    const player = this._scenePreviewPlayer;
    this._scenePreviewPlayer = null;
    try {
      this._scenePreviewPlaced = this._mountScenePlayer(this._scenePreviewAsset, player);
      if (!this._scenePreviewPlaced) throw new Error("场景放置失败，请重试");
      this._scenePreviewStatus("ready", "");
      return true;
    } catch (error) { player.dispose(); this._scenePreviewStatus("error", visitorMessage(error, "场景放置失败，请重试")); return false; }
  },
  toggleScenePreviewPlayback() {
    if (this._retrievalPaused || this._disposed) return;
    const player = this._mountedScenePreviewPlayer;
    if (player?.state === "playing") player.pause();
    else if (player?.state === "ended") player.restart();
    else player?.play();
  },
  restartScenePreviewPlayback() {
    if (!this._retrievalPaused && !this._disposed) this._mountedScenePreviewPlayer?.restart();
  },
  retryScenePreview() {
    if (!this._scenePreviewMode || this._disposed || this._retrievalPaused) return;
    if (!this._arReady) { this.retryAR(); return; }
    this._cancelScenePreview();
    this._clearRemoteAssets();
    this._beginScenePreview();
  },
};
