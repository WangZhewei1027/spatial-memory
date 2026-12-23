// Converted once from the mini program's components/ar-shell/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx, slots }) {
  return (
    <>
      <El tag="view" className={cx("ar-shell ar-theme")}>
        <El tag="view" className={cx("scene-slot")}>{slots["scene"]}</El>
        <El tag="view" className={cx("top-slot")}>{slots["top"]}</El>
        <El tag="view" className={cx("top-center-slot")}>{slots["top-center"]}</El>
        <El tag="view" className={cx("overlay-slot")}>{slots["overlay"]}</El>
        {d.items.length ? (
          <El tag="view" className={cx(`bottom-area ${d.keyboardHeight > 0 ? 'bottom-area--typing' : ''}`)} style={`bottom: ${d.keyboardHeight}px;`}>
            <El tag="view" className={cx(`bottom-panel ${d.expanded ? '' : 'bottom-panel--collapsed'}`)}>{slots["bottom"]}</El>
            <El tag="view" className={cx("bottom-navbar")} ariaLabel="AR 活动导航">
              {(d.items || []).map((item, index) => (
                <El tag="button" key={item.key} size="mini" className={cx(`bottom-nav-item ${d.active === item.key && d.expanded ? 'bottom-nav-item--active' : ''}`)} onTap={bind("onSelect")} ariaLabel={`${d.active === item.key && d.expanded ? '收起' : '打开'}${item.label}面板`} dataset={{ panel: item.key }}>
                  <El tag="view" className={cx("nav-icon-wrap")}>
                    <El tag="image" className={cx("nav-icon")} src={`/assets/${item.icon}.svg`} mode="aspectFit" />
                    {item.badge === 'warning' ? (
                      <El tag="view" className={cx("nav-status-dot nav-status-dot--warning")} />
                    ) : item.badge === 'ready' ? (
                      <El tag="view" className={cx("nav-status-dot")} />
                    ) : null}
                  </El>
                  <El tag="text" className={cx("nav-label")}>{item.label}</El>
                </El>
              ))}
            </El>
          </El>
        ) : null}
      </El>
    </>
  );
}
