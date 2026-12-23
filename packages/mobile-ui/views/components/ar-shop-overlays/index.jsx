// Converted once from the mini program's components/ar-shop-overlays/index.wxml. From here on this file is the mobile web and iOS version of that template.
import { El } from "../../../runtime.js";

export default function View({ d, bind, cx }) {
  return (
    <>
      <El tag="view" className={cx("ar-theme")}>
        {d.reward.visible ? (
          <El tag="view" className={cx("checkin-mask")} onTap={bind("onClose")}>
            <El tag="view" className={cx("checkin-modal")} catchTap={bind("")}>
              <El tag="text" className={cx("checkin-modal-title")}>{d.reward.title}{" · 打卡成功"}</El>
              {d.reward.image ? (
                <El tag="image" className={cx("checkin-modal-img")} src={d.reward.image} mode="aspectFit" />
              ) : null}
              <El tag="view" className={cx("checkin-modal-actions")}>
                {d.reward.image ? (
                  <El tag="view" className={cx("checkin-save-btn")} onTap={bind("onSave")}>保存到相册</El>
                ) : null}
                <El tag="view" className={cx("checkin-close-btn")} onTap={bind("onClose")}>关闭</El>
              </El>
            </El>
          </El>
        ) : null}
      </El>
    </>
  );
}
