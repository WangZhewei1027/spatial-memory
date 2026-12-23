// Converted once from the mini program's pages/office-vps/office-vps.wxml. From here on this file is the mobile web and iOS version of that template.
import { El, Use } from "../../../runtime.js";

export default function View({ d, bind, cx, self }) {
  return (
    <>
      {d.streaming ? (
        <El tag="view" className={cx("finder")}>
          {d.mountAR ? (
            <Use path="components/office-vps-ar/index" owner={self} className={cx("ar-viewport")} id="vps-ar" onArready={bind("arReady")} onArtracking={bind("arTracking")} onArerror={bind("arError")} dataset={{ run: d.streamRun }} />
          ) : null}
          <El tag="cover-view" className={cx("finder-hud")} style={`bottom:${d.bottomInset}px;`}>
            <El tag="cover-view" className={cx("finder-line")}>
              <El tag="cover-view" className={cx("finder-status")}>{d.streamStatus}</El>
              {d.streamCount ? (
                <El tag="cover-view" className={cx("finder-count")}>{d.streamGood}{" / "}{d.streamCount}{" 帧定位成功"}</El>
              ) : null}
            </El>
            {d.streamProblem ? (
              <El tag="cover-view" className={cx("finder-message")}>{d.streamProblem}</El>
            ) : null}
            {d.detailsOpen ? (
              <El tag="cover-view" className={cx("finder-details")}>
                {d.streamCenter ? (
                  <El tag="cover-view">{"最近 VPS 位置　"}{d.streamCenter}</El>
                ) : null}
                {d.streamForward ? (
                  <El tag="cover-view">{"最近 VPS 朝向　"}{d.streamForward}</El>
                ) : null}
                {d.streamMetrics ? (
                  <El tag="cover-view">{d.streamSize}{" · "}{d.streamMetrics}</El>
                ) : null}
                {d.streamLastTime ? (
                  <El tag="cover-view">{"上次成功 "}{d.streamLastTime}</El>
                ) : null}
                {d.streamTransportErrors ? (
                  <El tag="cover-view">{"请求异常 "}{d.streamTransportErrors}{" 次"}</El>
                ) : null}
                {d.streamError ? (
                  <El tag="cover-view">{"参考点偏差 "}{d.streamError}</El>
                ) : null}
                {d.streamDelta ? (
                  <El tag="cover-view">{"同点位置变化 "}{d.streamDelta}</El>
                ) : null}
                {d.streamCenter && d.reprojection && !d.baselineText ? (
                  <El tag="cover-view" className={cx("finder-baseline")} onTap={bind("freezeStreamPoint")}>记录当前同点基准</El>
                ) : null}
                {d.baselineText ? (
                  <El tag="cover-view" className={cx("finder-baseline")} onTap={bind("clearBaseline")}>清除同点基准</El>
                ) : null}
                {!d.streamCount && !d.streamTransportErrors ? (
                  <El tag="cover-view">等待首帧定位结果</El>
                ) : null}
              </El>
            ) : null}
            <El tag="cover-view" className={cx("finder-actions")}>
              <El tag="cover-view" className={cx("finder-details-button")} onTap={bind("toggleDetails")} ariaRole="button">
                {d.detailsOpen ? '收起详情' : '定位详情'}
              </El>
              <El tag="cover-view" className={cx("finder-stop live-button")} onTap={bind("stopStream")} ariaRole="button">停止实时定位</El>
            </El>
          </El>
        </El>
      ) : (
        <El tag="view" className={cx("vps-page")}>
          <El tag="view" className={cx("page-navigation")} style={`padding-top:${d.headerTop}px; height:${d.headerHeight}px;`}>
            <El tag="button" className={cx("page-back")} onTap={bind("leavePage")} ariaLabel="返回">‹ 返回</El>
          </El>
          <El tag="view" className={cx("header")}>
            <El tag="text" className={cx("title")}>办公室稀疏地图</El>
            <El tag="text" className={cx("subtitle")}>GoPro 360 · 2026 年 12 月 3 日</El>
          </El>
          <El tag="view" className={cx("connection")}>
            <El tag="view" className={cx("connection-state")}>
              <El tag="view" className={cx(`light ${d.ready ? 'online' : ''}`)} />
              <El tag="text">{d.serviceState}</El>
            </El>
            {d.endpoint ? (
              <El tag="text" className={cx("address")} selectable={true}>{d.endpoint}</El>
            ) : null}
            {d.endpoint && (!d.ready || !d.hasSample) ? (
              <El tag="button" className={cx("link")} onTap={bind("connect")} disabled={d.busy || d.streaming}>{d.ready ? '刷新样本' : '重新连接'}</El>
            ) : null}
          </El>
          {d.endpoint ? (
            <>
              <El tag="view" className={cx("card live-card")}>
                <El tag="view" className={cx("live-header")}>
                  <El tag="view" className={cx("card-heading")}>实时相机定位</El>
                  <El tag="text" className={cx(d.streamCenter ? 'pass' : 'live-status')}>{d.streamStatus}</El>
                </El>
                <El tag="text" className={cx("hint")}>对准中间的会议桌，把桌旁的门框或书架也拍进去。定位后，绕桌移动，观察方块底面是否始终贴在桌面同一处。</El>
                <El tag="button" className={cx("reference-toggle")} onTap={bind("toggleReference")}>
                  <El tag="text">{d.referenceText ? '已填写独立参考点' : '独立参考点（选填）'}</El>
                  <El tag="text">{d.referenceOpen ? '收起' : '展开'}</El>
                </El>
                {d.referenceOpen ? (
                  <El tag="view" className={cx("reference-form")}>
                    <El tag="text" className={cx("hint")}>将镜头中心放到已独立标定的点，填入它在本地图中的 X、Y、Z。录入实测比例可换算为米。</El>
                    <El tag="label">
                      <El tag="text">参考 X，Y，Z（地图单位）</El>
                      <El tag="input" type="text" value={d.referenceText} onInput={bind("editReference")} disabled={d.busy || d.streaming} placeholder="例如 1.25, -0.80, 2.10" />
                    </El>
                    <El tag="label">
                      <El tag="text">米 / 地图单位（选填）</El>
                      <El tag="input" type="digit" value={d.scaleText} onInput={bind("editScale")} disabled={d.busy || d.streaming} placeholder="填入已标定的比例" />
                    </El>
                  </El>
                ) : null}
                <El tag="button" className={cx("primary live-button")} disabled={d.busy} onTap={bind("startStream")}>开始实时定位</El>
                {d.streamProblem ? (
                  <El tag="text" className={cx("miss")}>{d.streamProblem}</El>
                ) : null}
                {d.streamSettings ? (
                  <El tag="button" className={cx("link")} openType="openSetting">打开设置</El>
                ) : null}
                {d.streamCount || d.streamTransportErrors ? (
                  <El tag="view" className={cx("session")}>
                    <El tag="text">{"定位成功 "}{d.streamGood}{" / "}{d.streamCount}{" 帧"}</El>
                    {d.streamTransportErrors ? (
                      <El tag="text">{"请求异常 "}{d.streamTransportErrors}</El>
                    ) : null}
                    {d.streamLastTime ? (
                      <El tag="text">{"上次成功 "}{d.streamLastTime}</El>
                    ) : null}
                  </El>
                ) : null}
              </El>
              <El tag="view" className={cx("card")}>
                <El tag="view" className={cx("card-heading")}>单张照片定位</El>
                <El tag="text" className={cx("hint")}>在办公室用后置主摄 1× 拍摄固定物体，尽量包含不同距离的桌椅、门框或书架。</El>
                <El tag="view" className={cx("actions")}>
                  <El tag="button" className={cx("primary")} onTap={bind("choosePhoto")} disabled={d.busy || d.streaming} dataset={{ source: "camera" }}>
                    拍照
                  </El>
                  <El tag="button" className={cx("secondary")} onTap={bind("choosePhoto")} disabled={d.busy || d.streaming} dataset={{ source: "album" }}>
                    从相册选择
                  </El>
                </El>
                {d.photo ? (
                  <El tag="image" className={cx("preview")} src={d.photo} mode="aspectFit" />
                ) : null}
                {d.photo ? (
                  <>
                    <El tag="button" className={cx("upload primary")} onTap={bind("locatePhoto")} disabled={d.busy || d.streaming || d.photoDone}>
                      {d.photoDone ? '这张照片已测试' : '上传并定位这张照片'}
                    </El>
                    <El tag="text" className={cx("note")}>照片将发送到上方显示的本机服务。</El>
                  </>
                ) : null}
                {d.totalLive ? (
                  <El tag="view" className={cx("session")}>
                    <El tag="text">本次现场定位</El>
                    <El tag="text">{d.acceptedLive}{" / "}{d.totalLive}{" 成功 · "}{d.successRate}</El>
                  </El>
                ) : null}
              </El>
              <El tag="view" className={cx("card replay")}>
                <El tag="view" className={cx("card-heading")}>用参考样本测试</El>
                <El tag="text" className={cx("hint")}>用一张未参与建图的同视频照片跑完整定位，将结果与相邻建图位姿的插值比较。</El>
                {d.hasSample ? (
                  <El tag="button" className={cx("secondary sample-button")} disabled={d.busy || d.streaming} onTap={bind("locateSample")}>运行参考样本</El>
                ) : d.ready ? (
                  <El tag="text" className={cx("note")}>本机服务尚未提供参考照片。</El>
                ) : null}
              </El>
            </>
          ) : null}
          {d.working || d.problem ? (
            <El tag="view" id="vps-status" className={cx(`notice ${d.problem ? 'issue' : ''}`)} ariaLive="polite">
              <El tag="text">{d.problem || d.working}</El>
              {d.needsSettings ? (
                <El tag="button" className={cx("link")} openType="openSetting">打开设置</El>
              ) : null}
            </El>
          ) : null}
          {d.resultTitle ? (
            <El tag="view" id="vps-result" className={cx("card result")}>
              <El tag="view" className={cx(`card-heading ${d.accepted ? 'pass' : 'miss'}`)}>{d.resultTitle}</El>
              {d.samplePhoto ? (
                <El tag="image" className={cx("preview")} src={d.samplePhoto} mode="aspectFit" />
              ) : null}
              {d.resultDetail ? (
                <El tag="text" className={cx("hint")}>{d.resultDetail}</El>
              ) : null}
              {d.accepted ? (
                <>
                  {d.referenceError ? (
                    <El tag="view" className={cx("measurement")}>
                      <El tag="text">{d.referenceLabel}{" · 位置偏差"}</El>
                      <El tag="text" className={cx("distance")}>{d.referenceError}</El>
                      {d.angleError ? (
                        <El tag="text">{"姿态角偏差 "}{d.angleError}</El>
                      ) : null}
                    </El>
                  ) : d.resultKind === 'live' ? (
                    <El tag="text" className={cx("hint")}>本张照片未提供参考位置。</El>
                  ) : null}
                  <El tag="view" className={cx("data-row")}>
                    <El tag="text">相机中心 XYZ（地图单位）</El>
                    <El tag="text" selectable={true}>{d.center}</El>
                  </El>
                  <El tag="view" className={cx("data-row")}>
                    <El tag="text">相机到地图的四元数 XYZW</El>
                    <El tag="text" selectable={true}>{d.rotation}</El>
                  </El>
                </>
              ) : null}
              <El tag="text" className={cx("metrics")}>{d.metrics}</El>
              {d.accepted && d.resultKind === 'live' ? (
                <El tag="view" className={cx("repeat")}>
                  {d.repeatDistance ? (
                    <El tag="text" className={cx("pass")}>{"同点位置变化 "}{d.repeatDistance}</El>
                  ) : null}
                  {!d.baselineText ? (
                    <El tag="text" className={cx("hint")}>想测重复性？记录这次的位置，保持镜头中心不动，再拍一张。</El>
                  ) : null}
                  {!d.baselineText ? (
                    <El tag="button" className={cx("link")} onTap={bind("setBaseline")} disabled={d.busy || d.streaming}>设为同点基准</El>
                  ) : null}
                </El>
              ) : null}
            </El>
          ) : null}
          {d.baselineText ? (
            <El tag="view" className={cx("card")}>
              <El tag="view" className={cx("card-heading")}>同点重复性</El>
              <El tag="text" className={cx("hint")}>{"基准 XYZ "}{d.baselineText}。请在同一位置再拍。移动到新位置前，请清除基准。</El>
              <El tag="button" className={cx("link")} onTap={bind("clearBaseline")} disabled={d.busy || d.streaming}>清除基准</El>
            </El>
          ) : null}
        </El>
      )}
    </>
  );
}
