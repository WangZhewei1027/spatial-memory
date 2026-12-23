// Converted once from the mini program's pages/scene/scene.wxml. From here on this file is the mobile web and iOS version of that template.
import { El, Use } from "../../../runtime.js";

export default function View({ d, bind, cx, self }) {
  return (
    <>
      <El tag="view" className={cx("scene-preview")}>
        {d.sceneId && !d.invalid ? (
          <Use path="components/xr-start/index" owner={self} id="preview" sceneId={d.sceneId} sceneOrganizationId={d.organizationId} width={d.renderWidth} height={d.renderHeight} style={`width:${d.width}px;height:${d.height}px`} onScenestatus={bind("onSceneStatus")} onSceneplayback={bind("onScenePlayback")} onRenderstatus={bind("onRenderStatus")} />
        ) : null}
        {d.state === 'error' || d.state === 'empty' ? (
          <El tag="view" className={cx("scene-problem")} ariaLive="polite">{d.message}</El>
        ) : null}
        {d.state !== 'ready' && !d.invalid ? (
          <El tag="button" className={cx("place-button")} disabled={d.state !== 'placeable' && d.state !== 'error' && d.state !== 'empty'} onTap={bind("place")}>
            {d.state === 'error' || d.state === 'empty' ? '重试' : d.state === 'placeable' ? '放置场景' : d.state === 'localizing' ? d.message : d.state === 'tracking' ? '正在定位…' : '正在加载…'}
          </El>
        ) : null}
        {d.state === 'ready' ? (
          <El tag="view" className={cx("transport")}>
            <El tag="button" className={cx("transport-button transport-play")} hoverClass={cx("transport-pressed")} onTap={bind("togglePlayback")} ariaLabel={d.playback === 'playing' ? '暂停播放' : '播放'}>
              <El tag="image" className={cx("transport-icon")} src={d.playback === 'playing' ? '/assets/scene-pause.svg' : '/assets/scene-play.svg'} mode="aspectFit" ariaHidden={true} />
            </El>
            <El tag="button" className={cx("transport-button")} hoverClass={cx("transport-pressed")} onTap={bind("restart")} ariaLabel="从头播放">
              <El tag="image" className={cx("transport-icon")} src="/assets/scene-reset.svg" mode="aspectFit" ariaHidden={true} />
            </El>
          </El>
        ) : null}
      </El>
    </>
  );
}
