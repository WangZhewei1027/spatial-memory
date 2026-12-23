// Converted once from the mini program's components/ar-forest-panel/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx }) {
  return (
    <>
      {d.active ? (
        <El tag="view" className={cx("forest-panel")}>
          <El tag="view" className={cx("forest-tip")}>选择一条林路，在 AR 中找一块平面种树</El>
          <El tag="scroll-view" scrollY={true} className={cx("forest-list")}>
            {(d.activities || []).map((item, index) => (
              <El tag="button" key={item.id} className={cx("forest-go")} onTap={bind("onOpen")} dataset={{ placement: item.id }}>
                <El tag="image" className={cx("forest-go-icon")} src="/assets/forest.svg" mode="aspectFit" />
                <El tag="text" className={cx("forest-go-name")}>{item.display_name}</El>
                <El tag="view" className={cx("forest-go-arrow")} ariaHidden={true}>›</El>
              </El>
            ))}
          </El>
        </El>
      ) : null}
    </>
  );
}
