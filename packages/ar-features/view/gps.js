const GPS_RETRY_MS = 10000;

/** GPS 定位相关方法 */
module.exports = {
  updateGPS({ latitude, longitude, accuracy }) {
    if (this._disposed || this._pageVisible === false ||
      !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180) return;
    const isFirst = !this.gpsReady;
    // sampledAt：收到这次定位的时间，供识别模式判断持续定位是否还新鲜
    this.currentGPS = { latitude, longitude, accuracy, sampledAt: Date.now() };
    this.gpsReady = true;
    if (isFirst && !this.firstFetchDone) {
      this.firstFetchDone = true;
      // 不在此直接拉取：首批放置依赖 AR 相机位姿，需等 ar-ready + 稳定延迟。
      // 由 GPS 与 AR 两侧共同触发，谁后就绪谁启动（见 _maybeStartFirstFetch）。
      this._maybeStartFirstFetch();
    }
  },

  /**
   * 首批拉取启动闸门：必须 GPS 与 AR 同时就绪才触发，且仅触发一次。
   * AR 就绪后额外等待 firstFetchDelayMs，让相机 VIO 位姿收敛，
   * 避免首批素材因相机 worldMatrix 未稳定（forward 退化为世界 +Z）而落到身后。
   */
  _maybeStartFirstFetch() {
    if (this._disposed || this._retrievalPaused || this._firstFetchStarted || this.retrievalMode === "anchor")
      return;
    if (!this.gpsReady || !this._arReady) return;
    this._firstFetchStarted = true;
    const delay =
      (require("./config").firstFetchDelayMs != null
        ? require("./config").firstFetchDelayMs
        : 1000) | 0;
    this._firstFetchTimer = setTimeout(() => {
      if (this._disposed || this._retrievalPaused) return;
      this.fetchNearbyAssets();
      this.fetchHugeAssets();
    }, delay);
  },

  startGPSWatch() {
    if (this._gpsWatch || this._disposed || this._pageVisible === false || this._scenePreviewMode) return;
    const watch = this._gpsWatch = { request: 0 };
    const active = () => this._gpsWatch === watch && !this._disposed && this._pageVisible !== false;
    // 静止时持续定位未必有首个回调。进入和恢复前台都主动取一次，
    // 此后仅在监听没有新坐标时补取，包含监听启动失败、定位超时的情况。
    const refresh = () => {
      if (!active()) return;
      watch.timer = setTimeout(refresh, GPS_RETRY_MS);
      const previous = this.currentGPS;
      if (previous && Date.now() - previous.sampledAt < GPS_RETRY_MS) return;
      const request = ++watch.request;
      require("#host/device").getLocation({
        type: "wgs84",
        isHighAccuracy: true,
        highAccuracyExpireTime: 3000,
        success: (res) => {
          // 延迟返回的旧请求不能覆盖更新的持续定位。
          if (active() && watch.request === request && this.currentGPS === previous) this.updateGPS(res);
        },
      });
    };
    refresh();
    if (!require("#host/device").startLocationUpdate || !require("#host/device").onLocationChange) return;
    require("#host/device").startLocationUpdate({
      type: "wgs84",
      success: () => {
        if (!active()) return;
        watch.listener = (res) => { if (active()) this.updateGPS(res); };
        require("#host/device").onLocationChange(watch.listener);
      },
    });
  },

  stopGPSWatch() {
    const watch = this._gpsWatch;
    this._gpsWatch = null;
    this.currentGPS = null;
    this.gpsReady = this.firstFetchDone = false;
    if (!watch) return;
    clearTimeout(watch.timer);
    // 页面还在使用微信的共享定位服务，只移除本组件的监听。
    if (watch.listener) require("#host/device").offLocationChange?.(watch.listener);
  },
};
