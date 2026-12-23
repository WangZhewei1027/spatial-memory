// Converted once from the mini program's components/forest-view/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx, children }) {
  return (
    <>
      {d.fallback ? (
        <El tag="view" className={cx("fallback")}>{children}</El>
      ) : (
        <El tag="view" className={cx("stage")}>
          <El tag="canvas" id="tree-canvas" className={cx("model")} type="webgl2" ariaLabel="记忆树，左右拖动旋转" onTouchstart={bind("startDrag")} onTouchmove={bind("drag")} onTouchend={bind("endDrag")} onTouchcancel={bind("endDrag")} onWebglcontextlost={bind("onContextLost")} />
          <El tag="view" className={cx("hint")}>左右拖动旋转</El>
        </El>
      )}
    </>
  );
}
