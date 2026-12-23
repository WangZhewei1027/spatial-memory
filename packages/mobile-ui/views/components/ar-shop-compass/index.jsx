// Converted once from the mini program's components/ar-shop-compass/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, cx }) {
  return (
    <>
      {d.active && d.navigation.visible ? (
        <El tag="view" className={cx("nav-overlay ar-theme")}>
          <El tag="view" className={cx("nav-compass-ring")}>
            <El tag="view" className={cx("nav-arrow-wrap")} style={`transform: rotate(${d.navigation.angle}deg)`}>
              <El tag="view" className={cx("nav-arrow-head")} />
              <El tag="view" className={cx("nav-arrow-tail")} />
            </El>
          </El>
          <El tag="view" className={cx("nav-info-row")}>
            <El tag="text" className={cx("nav-shop-name")}>{d.navigation.title}</El>
            <El tag="text" className={cx("nav-dist")}>{d.navigation.distance}</El>
          </El>
        </El>
      ) : null}
    </>
  );
}
