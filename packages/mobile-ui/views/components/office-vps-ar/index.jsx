// Converted once from the mini program's components/office-vps-ar/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ bind, cx }) {
  return (
    <>
      <El tag="canvas" id="office-ar-canvas" type="webgl2" className={cx("camera")} onWebglcontextlost={bind("onContextLost")} />
    </>
  );
}
