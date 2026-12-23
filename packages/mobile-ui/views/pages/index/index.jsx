// Converted once from the mini program's pages/index/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx }) {
  return (
    <>
      <El tag="view" className={cx("tab-content")}>
        <El tag="view" className={cx("tab-heading")} role="heading">公共场景</El>
        {d.scenes.length ? (
          <El tag="view" className={cx("scene-list")}>
            {(d.scenes || []).map((item, index) => (
              <El tag="button" key={item.id} className={cx("scene-card")} hoverClass={cx("scene-card-pressed")} onTap={bind("onOpenScene")} dataset={{ id: item.id }}>
                <El tag="view" className={cx("scene-cover")}>
                  {item.cover ? (
                    <El tag="image" className={cx("cover-image")} src={item.cover} mode="aspectFill" lazyLoad={true} onError={bind("onCoverError")} ariaHidden={true} dataset={{ id: item.id, cover: item.cover }} />
                  ) : (
                    <El tag="view" className={cx("cover-mark")} ariaHidden={true} />
                  )}
                </El>
                <El tag="view" className={cx("scene-details")}>
                  <El tag="text" className={cx("scene-name")}>{item.name}</El>
                  <El tag="view" className={cx("list-arrow")} ariaHidden={true} />
                </El>
              </El>
            ))}
          </El>
        ) : null}
        {d.loading && !d.scenes.length ? (
          <El tag="view" className={cx("scene-list")} ariaLabel="正在加载公共场景">
            {([1, 2] || []).map((item, index) => (
              <El tag="view" key={item} className={cx("scene-card")}>
                <El tag="view" className={cx("scene-cover skeleton")} />
                <El tag="view" className={cx("scene-details")}>
                  <El tag="view" className={cx("skeleton skeleton-name")} />
                </El>
              </El>
            ))}
          </El>
        ) : d.error ? (
          <El tag="view" className={cx("tab-message")}>
            <El tag="text">公共场景加载失败</El>
            <El tag="button" className={cx("tab-action")} onTap={bind("retryScenes")}>重试</El>
          </El>
        ) : !d.scenes.length ? (
          <El tag="view" className={cx("tab-message")}>
            <El tag="text">暂无公共场景</El>
          </El>
        ) : d.hasMore ? (
          <El tag="button" className={cx("tab-action more-scenes")} disabled={d.loading} onTap={bind("loadMoreScenes")}>{d.loading ? '正在加载…' : '加载更多'}</El>
        ) : null}
      </El>
    </>
  );
}
