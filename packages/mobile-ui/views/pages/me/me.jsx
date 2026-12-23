// Converted once from the mini program's pages/me/me.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx }) {
  return (
    <>
      <El tag="view" className={cx("tab-content")}>
        {(d.activityCards || []).map((item, index) => (
          <El tag="navigator" key={item.id} url={item.url} className={cx(`grove-entry ${item.primary ? 'plant-entry' : ''}`)} hoverClass={cx("history-row-pressed")}>
            {item.icon ? (
              <El tag="image" src={item.icon} className={cx("grove-mark")} mode="aspectFit" />
            ) : null}
            <El tag="view" className={cx("history-details")}>
              <El tag="view" className={cx("history-name")}>{item.title}</El>
              <El tag="view" className={cx(`history-meta ${item.highlight ? 'card-news' : ''}`)}>{item.description}</El>
            </El>
            <El tag="view" className={cx("list-arrow")} ariaHidden={true} />
          </El>
        ))}
        <El tag="view" className={cx("tab-heading")} role="heading">浏览记录</El>
        {d.history.length ? (
          <El tag="view" className={cx("history-list")}>
            {(d.history || []).map((item, index) => (
              <El tag="button" key={item.key} className={cx("history-row")} hoverClass={cx("history-row-pressed")} onTap={bind("onSelectHistory")} dataset={{ key: item.key }}>
                <El tag="text" className={cx("history-kind")}>{item.kind}</El>
                <El tag="view" className={cx("history-details")}>
                  <El tag="text" className={cx("history-name")}>{item.name}</El>
                  {item.organization || item.viewedAt ? (
                    <El tag="view" className={cx("history-meta")}>
                      {item.organization ? (
                        <El tag="text">{item.organization}</El>
                      ) : null}
                      {item.viewedAt ? (
                        <El tag="text">{item.viewedAt}</El>
                      ) : null}
                    </El>
                  ) : null}
                </El>
                <El tag="view" className={cx("list-arrow")} ariaHidden={true} />
              </El>
            ))}
          </El>
        ) : (
          <El tag="view" className={cx("tab-message")}>
            <El tag="text">暂无浏览记录</El>
          </El>
        )}
        {d.showOfficeVps ? (
          <El tag="navigator" className={cx("vps-entry")} url="/pages/office-vps/office-vps" hoverClass={cx("history-row-pressed")}>
            <El tag="text">办公室 VPS 定位测试</El>
            <El tag="view" className={cx("list-arrow")} ariaHidden={true} />
          </El>
        ) : null}
      </El>
    </>
  );
}
