// Converted once from the mini program's components/ar-debug-bar/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, cx }) {
  return (
    <>
      <El tag="scroll-view" scrollX={true} className={cx("debug-bar ar-theme")} showScrollbar={false} ariaLabel="调试信息，可横向滑动">
        <El tag="view" className={cx("debug-line")}>
          {(d.items || []).map((item, index) => (
            <El tag="view" key={item.key} className={cx(`debug-item debug-item--${item.level || 'info'}`)}>
              <El tag="text" className={cx("debug-label")}>{item.label}</El>
              <El tag="text">{item.value}</El>
            </El>
          ))}
        </El>
      </El>
    </>
  );
}
