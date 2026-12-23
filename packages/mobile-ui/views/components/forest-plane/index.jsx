// Converted once from the mini program's components/forest-plane/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ bind, cx }) {
  return (
    <>
      <El tag="canvas" id="plane" className={cx("plane")} type="webgl2" onTouchstart={bind("onStart")} onTouchend={bind("onEnd")} onTouchcancel={bind("onCancel")} onWebglcontextlost={bind("onContextLost")} />
    </>
  );
}
