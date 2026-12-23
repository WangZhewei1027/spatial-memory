// Converted once from the mini program's components/ar-danmaku-panel/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx }) {
  return (
    <>
      {d.active ? (
        <El tag="view" className={cx("feature-panel ar-theme")}>
          {d.activity ? (
            <El tag="view" className={cx("panel-heading")}>
              {d.activities.length > 1 ? (
                <El tag="picker" className={cx("activity-selector")} range={d.activities} rangeKey="display_name" value={d.selected} disabled={d.submitting} onChange={bind("onSelect")} ariaLabel="选择留言活动">
                  <El tag="view" className={cx("activity-picker")}>
                    <El tag="text" className={cx("panel-title activity-name")}>{d.activity.display_name}</El>
                    <El tag="image" className={cx("picker-chevron")} src="/assets/chevron-down.svg" mode="aspectFit" />
                  </El>
                </El>
              ) : (
                <El tag="text" className={cx("panel-title activity-name")}>{d.activity.display_name}</El>
              )}
              <El tag="text" className={cx("input-counter")}>{d.text.length}{" / "}{d.limit}</El>
            </El>
          ) : d.loading ? (
            <El tag="text" className={cx("panel-title")}>正在加载留言活动…</El>
          ) : null}
          {d.loading && d.activity ? (
            <El tag="text" className={cx("activity-status")}>正在更新活动…</El>
          ) : null}
          {d.error ? (
            <El tag="button" className={cx("activity-retry")} onTap={bind("onRetry")}>{d.error}</El>
          ) : null}
          {d.ready && d.activity ? (
            <>
              {!d.located ? (
                <El tag="text" className={cx("activity-status")}>等待定位后可留言</El>
              ) : !d.inRange ? (
                <El tag="text" className={cx("activity-status")}>进入活动范围后可留言</El>
              ) : null}
              <El tag="view" className={cx("danmaku-composer")}>
                <El tag="input" className={cx("danmaku-input")} placeholder="发个弹幕到AR世界~" placeholderClass={cx("danmaku-placeholder")} ariaLabel="弹幕留言" adjustPosition={false} onKeyboardheightchange={bind("onKeyboard")} onBlur={bind("onBlur")} value={d.text} onInput={bind("onInput")} maxlength={d.limit} disabled={d.submitting} confirmType="send" onConfirm={bind("onSubmit")} />
                <El tag="button" size="mini" className={cx("danmaku-send")} disabled={!d.canSubmit} loading={d.submitting} onTap={bind("onSubmit")} ariaLabel={d.submitting ? '发送中' : '发送留言'}>
                  {!d.submitting ? (
                    <El tag="image" className={cx("send-icon")} src="/assets/send.svg" mode="aspectFit" />
                  ) : null}
                </El>
              </El>
            </>
          ) : null}
        </El>
      ) : null}
    </>
  );
}
