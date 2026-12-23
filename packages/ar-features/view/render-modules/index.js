const { registerScene } = require("./scene");
const { activityDefinitions } = require("#host/activities/registry");
require("#host/activities/index");

/** Feature assembly only. RenderLayers itself has no knowledge of these modules. */
module.exports = (config) => ({
  _attachRenderModules() {
    const layers = this._runtime.layers;
    const world = layers.register({ id: "world", label: "投放", order: 0,
      onResume: () => { this._lastFetchTime = 0; },
      onPause: () => world.clear("pause"),
      onReset: () => this._clearAssetState(false),
      onFrame: ({ dt, camera }) => {
        this._frameDelta = dt;
        if (this.retrievalMode !== "anchor") this.tickRepulsion();
        this.tickAudioVolume(); this.tickModelAnimation("world"); this.tickHugeModels();
        for (const entry of this.nodeList) if (entry.type !== "scene" && entry.billboardEl) entry.billboardEl.lookAt(camera.position);
      },
    });
    const scene = registerScene({ layers, host: this, staggerMs: config.placeStaggerMs });
    // Each kind of activity registers its own layers; this file never names a kind.
    const activities = {};
    const context = { layers, config, enabled: !this._scenePreviewMode,
      getLocation: () => this.currentGPS, getHeading: () => this._compassHeading, getStyle: () => this._textAssetStyle,
      onDiscovery: detail => {
        this._broadcastActivities(detail);
        this.triggerEvent("activitiesload", detail);
      },
    };
    for (const definition of activityDefinitions()) {
      const module = definition.registerLayers?.(context);
      if (module) activities[definition.type] = module;
    }
    this._activityModules = activities;
    const confetti = layers.register({ id: "confetti", label: "彩带", order: 200, depth: "isolated", lit: false, enabled: false,
      onPause: () => this.stopRandomConfetti(), onReset: () => this.stopRandomConfetti(),
      onFrame: ({ dt }) => { this._frameDelta = dt; this.startRandomConfetti(); this.tickConfetti(); },
    });
    this._renderModules = { world, scene, ...activities, confetti };
    this.scene = world.root.parent;
    this.shadowRoot = world.root;
    this._syncRenderModules();
  },
  _syncRenderModules() {
    const modules = this._renderModules;
    if (!modules) return;
    modules.world.setEnabled(!this._scenePreviewMode);
    for (const module of Object.values(this._activityModules)) module.layer.setEnabled(!this._scenePreviewMode);
    modules.confetti.setEnabled(!this._scenePreviewMode && this._confettiEnabled && this.retrievalMode !== "anchor");
  },
  _getRenderLayer(type) { return type === "scene" ? this._renderModules?.scene.layer : this._renderModules?.world; },
  /** Every kind hears about a new activity list, whoever loaded it. */
  _broadcastActivities(detail) {
    for (const module of Object.values(this._activityModules || {})) this._runtime?.layers.dispatch(module.id, "availability", detail);
  },
  refreshActivityContent() {
    for (const module of Object.values(this._activityModules || {})) module.refresh?.();
  },
  applyActivityAvailability(activities, discoverySequence) {
    this._broadcastActivities({ activities, discoverySequence });
  },
  /** Sends one kind's own action to its AR layer, e.g. a message the visitor just posted. */
  dispatchActivity(type, action, payload) {
    const module = this._activityModules?.[type];
    return module ? this._runtime?.layers.dispatch(module.id, action, payload) : undefined;
  },
  onRenderLayersChange(layers) { if (!this._disposed) this.triggerEvent("renderlayers", { layers }); },
  onRenderLayerError({ moduleId, phase, error }) {
    this.reportAssetError({ id: moduleId, file_type: "render-layer" }, new Error(`${moduleId}/${phase}: ${error.message || error}`));
  },
});
