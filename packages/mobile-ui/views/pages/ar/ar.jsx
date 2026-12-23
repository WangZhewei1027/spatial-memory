// Converted once from the mini program's pages/ar/ar.wxml. From here on this file is the mobile web and iOS version of that template.
import { El, Use } from "../../../runtime.js";

export default function View({ d, bind, cx, self, slots }) {
  return (
    <>
      <Use path="components/ar-shell/index" owner={self} items={d.bottomNavItems} active={d.activeBottomPanel} expanded={d.bottomPanelExpanded} keyboardHeight={d.keyboardHeight} onPanelchange={bind("onPanelChange")} slots={{
          "scene": (
            <>
              <Use path="components/xr-start/index" owner={self} disableScroll={true} id="main-frame" width={d.renderWidth} height={d.renderHeight} style={`width:${d.width}px;height:${d.height}px;`} onModuleaction={bind("onModuleAction")} onMapconfigload={bind("onMapConfigLoad")} onActivitiesload={bind("onActivitiesLoad")} onRecognitionstatus={bind("onRecognitionStatus")} onRecognitionhint={bind("onRecognitionHint")} onMatchprogress={bind("onMatchProgress")} onRenderstatus={bind("onRenderStatus")} onAsseterror={bind("onAssetError")} onRenderlayers={bind("onRenderLayers")} />
            </>
          ),
          "top": (
            <>
              <Use path="components/ar-debug-bar/index" owner={self} items={d.debugItems} />
            </>
          ),
          "top-center": (
            <>
              {d.mapConfigReady && d.retrievalMode !== 'gps' ? (
                <Use path="components/ar-recognition-controls/index" owner={self} status={d.recognitionStatus} hintActive={d.recognitionHintActive} onModuleaction={bind("onModuleAction")} />
              ) : null}
              <Use path="components/ar-shop-compass/index" owner={self} navigation={d.shopNavigation} active={d.mapConfigReady && d.shopCheckinEnabled && d.showShopPanel && d.bottomPanelExpanded && d.activeBottomPanel === 'shop'} />
            </>
          ),
          "overlay": (
            <>
              {d.footerEnabled ? (
                <El tag="image" className={cx("ar-top-logo")} src="/assets/DHL-Outlined.png" mode="aspectFit" />
              ) : null}
              <Use path="components/ar-shop-overlays/index" owner={self} reward={d.shopReward} onModuleaction={bind("onModuleAction")} />
            </>
          ),
          "bottom": (
            <>
              <Use path="components/ar-danmaku-panel/index" owner={self} active={d.bottomPanelExpanded && d.activeBottomPanel === 'danmaku'} activity={d.activeDanmaku} activities={d.danmakuActivities} selected={d.selectedDanmakuIdx} submitting={d.isSubmitting} text={d.textContent} limit={d.danmakuLimit} loading={d.activitiesLoading} error={d.activitiesError} ready={d.mapConfigReady} inRange={d.danmakuInRange} located={!!d.location} canSubmit={d.canSubmit} onModuleaction={bind("onModuleAction")} />
              {d.mapConfigReady && d.shopCheckinEnabled ? (
                <Use path="components/shop-checkin/index" owner={self} id="shop-checkin" activities={d.shopActivities} visible={d.showShopPanel} panelCollapsed={d.activeBottomPanel !== 'shop' || !d.bottomPanelExpanded} location={d.location} compassHeading={d.compassHeading} onModuleaction={bind("onModuleAction")} />
              ) : null}
              <Use path="components/ar-forest-panel/index" owner={self} active={d.bottomPanelExpanded && d.activeBottomPanel === 'forest'} activities={d.forestActivities} onModuleaction={bind("onModuleAction")} />
            </>
          ),
        }} />
    </>
  );
}
