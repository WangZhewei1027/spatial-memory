// Converted once from the mini program's components/shop-checkin/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx }) {
  return (
    <>
      {d.visible && !d.panelCollapsed ? (
        <El tag="view" className={cx("shop-swiper-wrap")}>
          {d.activities.length > 1 ? (
            <El tag="picker" range={d.activities} rangeKey="display_name" value={d.selectedActivityIdx} disabled={!!d.submittingPointId} onChange={bind("onActivityChange")} ariaLabel="选择店铺打卡活动">
              <El tag="view" className={cx("shop-activity-picker")}>{d.activeActivity.display_name}{" · 切换活动"}</El>
            </El>
          ) : (
            <El tag="text" className={cx("shop-activity-title")}>{d.activeActivity.display_name}</El>
          )}
          {d.shops.length > 0 ? (
            <El tag="view" className={cx("shop-progress")}>
              <El tag="text" className={cx("shop-progress-text")}>{d.checkedInCount}/{d.shops.length}{" 已打卡"}</El>
            </El>
          ) : null}
          {d.progressError ? (
            <El tag="button" className={cx("shop-progress-retry")} onTap={bind("loadProgress")}>{d.progressError}</El>
          ) : null}
          {d.shopsLoading ? (
            <>
              <El tag="view" className={cx("shop-loading")}>加载中…</El>
            </>
          ) : d.shops.length === 0 ? (
            <>
              <El tag="view" className={cx("shop-loading")}>此活动暂无打卡点</El>
            </>
          ) : (
            <El tag="swiper" className={cx("shop-swiper")} previousMargin="60rpx" nextMargin="60rpx" current={d.selectedShopIdx} onChange={bind("onSwiperChange")}>
              {(d.shops || []).map((item, index) => (
                <El tag="swiper-item" key={item.id}>
                  <El tag="view" className={cx(`shop-card ${d.selectedShopIdx === index ? 'selected' : ''}`)}>
                    {item.image_url ? (
                      <El tag="image" className={cx("shop-card-img")} src={item.image_url} mode="aspectFill" />
                    ) : null}
                    <El tag="view" className={cx("shop-card-right")}>
                      <El tag="text" className={cx("shop-card-name")}>{item.name}</El>
                      <El tag="text" className={cx("shop-card-desc")}>{item.description}</El>
                      <El tag="view" className={cx("shop-card-bottom")}>
                        {item.distance !== undefined ? (
                          <El tag="text" className={cx("shop-card-dist")}>{"📍 "}{item.distance}m</El>
                        ) : (
                          <El tag="text" className={cx("shop-card-dist")}>{item.hasLocation ? '📍 定位中…' : '未设置位置'}</El>
                        )}
                        <El tag="view" className={cx(`shop-checkin-btn ${d.checkedPointIds[item.point_id] ? 'checked-in' : (item.canCheckin ? 'active' : 'disabled')}`)} onTap={bind("onCheckin")} ariaRole="button" ariaLabel={`${item.name}打卡`} ariaDisabled={!!d.submittingPointId || (!d.checkedPointIds[item.point_id] && !item.canCheckin)} dataset={{ idx: index }}>
                          {d.submittingPointId === item.id ? '提交中…' : d.checkedPointIds[item.point_id] ? '已打卡' : (item.canCheckin ? '打卡' : '无法打卡')}
                        </El>
                      </El>
                    </El>
                  </El>
                </El>
              ))}
            </El>
          )}
        </El>
      ) : null}
    </>
  );
}
