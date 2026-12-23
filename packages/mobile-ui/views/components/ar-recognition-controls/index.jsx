// Converted once from the mini program's components/ar-recognition-controls/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx }) {
  return (
    <>
      <El tag="view" className={cx("recognition-controls ar-theme")}>
        {d.hintActive ? (
          <El tag="view" className={cx("recognition-hint-border")} ariaHidden="true" />
        ) : null}
        <El tag="view" className={cx("recognition-copy")}>
          <El tag="text" className={cx("recognition-title")}>{d.hintActive ? '画面中可能有目标' : '图像识别'}</El>
          <El tag="text" className={cx("recognition-status")}>{d.status}</El>
        </El>
        <El tag="button" size="mini" className={cx("rescan-button")} onTap={bind("onRescan")}>重新扫描</El>
      </El>
    </>
  );
}
