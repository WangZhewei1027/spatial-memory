// Converted once from the mini program's components/xr-start/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx }) {
  return (
    <>
      <El tag="view" className={cx("ar-renderer")}>
        {d.simulatedCamera ? (
          <El tag="view" className={cx("simulated-view")} ariaHidden="true">
            <El tag="view" className={cx("simulated-floor")} />
          </El>
        ) : null}
        <El tag="canvas" id="ar-canvas" type="webgl2" className={cx("ar-canvas")} onTouchend={bind("onCanvasTap")} onWebglcontextlost={bind("onContextLost")} onWebglcontextrestored={bind("onContextRestored")} />
        {!d.sceneId && (d.renderError || !d.cameraReady || (!d.arReady && d.retrievalMode !== 'anchor')) ? (
          <El tag="view" className={cx("ar-message")}>
            <El tag="text">{d.renderError || d.renderStatus}</El>
            {d.renderError && d.canRetry ? (
              <El tag="button" size="mini" onTap={bind("retryAR")}>重新启动 AR</El>
            ) : null}
          </El>
        ) : null}
      </El>
    </>
  );
}
