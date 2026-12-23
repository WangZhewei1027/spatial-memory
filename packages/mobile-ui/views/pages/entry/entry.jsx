// Converted once from the mini program's pages/entry/entry.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx }) {
  return (
    <>
      <El tag="view" className={cx("container")}>
        <El tag="view" className={cx("header")}>
          <El tag="view" className={cx("logo-mark")} />
          {d.loaded ? (
            <>
              <El tag="text" className={cx("title")}>{d.title || '无组织名'}</El>
              {d.subtitle ? (
                <El tag="text" className={cx("subtitle")}>{d.subtitle}</El>
              ) : null}
            </>
          ) : (
            <>
              <El tag="view" className={cx("skeleton skeleton-title")} />
              <El tag="view" className={cx("skeleton skeleton-subtitle")} />
            </>
          )}
        </El>
        <El tag="view" className={cx("menu")}>
          {d.deniedPermText ? (
            <El tag="view" className={cx("perm-banner")}>
              <El tag="view" className={cx("perm-content")}>
                <El tag="text" className={cx("perm-title")}>{d.deniedPermText}权限未开启</El>
                <El tag="text" className={cx("perm-desc")}>开启后才能获取附近的 AR 素材与相机画面</El>
              </El>
              <El tag="button" className={cx("perm-btn")} openType="openSetting" onOpensetting={bind("onOpenSetting")}>去开启</El>
            </El>
          ) : null}
          {d.loaded && d.needsMap ? (
            <>
              {d.mapChoices.length ? (
                <El tag="picker" range={d.mapChoices} rangeKey="name" onChange={bind("onChooseMap")}>
                  <El tag="view" className={cx("card")}>
                    <El tag="text" className={cx("card-title")}>选择地图合集</El>
                    <El tag="view" className={cx("arrow")} />
                  </El>
                </El>
              ) : d.mapsError ? (
                <El tag="button" className={cx("card card-title")} onTap={bind("retryMaps")}>{d.mapsError}</El>
              ) : (
                <El tag="text" className={cx("card-desc")}>暂无可用地图合集</El>
              )}
            </>
          ) : d.loaded ? (
            <El tag="view" className={cx("card")} onTap={bind("goToAR")}>
              <El tag="view" className={cx("card-content")}>
                <El tag="text" className={cx("card-title")}>{d.isScene ? '预览场景' : '开启旅程'}</El>
                <El tag="text" className={cx("card-desc")}>{d.isScene ? '进入后点击按钮，将场景放置在前方' : '探索 AR 景观与互动体验'}</El>
              </El>
              <El tag="view" className={cx("card-action")}>
                <El tag="view" className={cx("arrow")} />
              </El>
            </El>
          ) : null}
          {(d.activityCards || []).map((item, index) => (
            <El tag="navigator" key={item.id} url={item.url} className={cx("card activity-entry")}>
              <El tag="view" className={cx("card-content")}>
                <El tag="text" className={cx("card-title")}>{item.title}</El>
                <El tag="text" className={cx("card-desc")}>{item.description}</El>
              </El>
              <El tag="view" className={cx("card-action")}>
                {item.icon ? (
                  <El tag="image" src={item.icon} mode="aspectFit" />
                ) : (
                  <El tag="view" className={cx("arrow")} />
                )}
              </El>
            </El>
          ))}
        </El>
        {d.showFooter ? (
          <El tag="view" className={cx("footer")}>
            <El tag="image" className={cx("footer-logo")} src="/assets/DHL-Outlined.png" mode="aspectFit" />
          </El>
        ) : null}
      </El>
    </>
  );
}
