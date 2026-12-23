// Converted once from the mini program's pages/forest/forest.wxml. From here on this file is the mobile web and iOS version of that template.
import { El, Use } from "../../../runtime.js";

function MarkTemplate({ p, cx }) {
  return (
    <>
      <El tag="text" className={cx(`imprint ${p.m.present ? 'here' : ''}`)} style={`color:${p.colors[p.m.color]}`}>
        {p.shapes[p.m.shape]}{" "}{p.m.code}
      </El>
    </>
  );
}

function StaticTreeTemplate({ p, cx }) {
  return (
    <>
      <El tag="view" ariaHidden={true} className={cx(`tree ${p.tree.wilted ? 'wilt' : ''}`)}>
        <El tag="view" className={cx("canopy")} style={`transform:scale(${0.65 + (p.tree.growth || 0) * 0.35})`}>
          <El tag="view" className={cx("lobe left")} />
          <El tag="view" className={cx("lobe top")} />
          <El tag="view" className={cx("lobe right")} />
          <El tag="view" className={cx("trunk")} />
          <El tag="view" className={cx("twig a")} />
          <El tag="view" className={cx("twig b")} />
          {(p.canopy || []).map((item, index) => (
            <El tag="view" key={item.id} className={cx(`bud ${item.shape} ${item.present ? 'shine' : ''}`)} style={`left:${item.x}%;top:${item.y}%;width:${item.size}rpx;height:${item.size * 1.25}rpx;background:${item.color};transform:translate(-50%,-50%) rotate(${item.angle}deg)`} />
          ))}
          {p.tree.flowering ? (
            <El tag="text" className={cx("flowers")}>✿　✿</El>
          ) : null}
        </El>
      </El>
    </>
  );
}

function ItemsTemplate({ p, bind, cx, self }) {
  return (
    <>
      {(p.view.items || []).map((item, index) => (
        <El tag="view" key={item.id} className={cx("tree-row")} onTap={bind("openTree")} ariaRole="button" dataset={{ id: item.id }}>
          <StaticTreeTemplate p={{tree:item}} bind={bind} cx={cx} self={self} />
          <El tag="view" className={cx("stretch")}>
            <El tag="view" className={cx("meta")}>{item.point}{" "}{item.distance}</El>
            <El tag="view" className={cx("topic quote")}>{item.latest ? '“' + item.latest.content + '”' : item.title}</El>
            <El tag="view" className={cx("meta")}>
              <MarkTemplate p={{m:item.latest ? item.latest.author : item.author,colors:p.colors,shapes:p.shapes}} bind={bind} cx={cx} self={self} />
              {"　"}{item.leaf_count ? item.leaf_count + ' 条留言' : item.readOnly ? '还没有留言' : '还没有留言，去说第一句'}
            </El>
            <El tag="view" className={cx("tags")}>
              {item.unread ? (
                <El tag="text">{item.unread}{" 条新动态"}</El>
              ) : null}
              {item.invitedMe ? (
                <El tag="text">邀请你共管</El>
              ) : null}
              {item.anniversary ? (
                <El tag="text">周年纪念</El>
              ) : null}
              {item.wilted ? (
                <El tag="text" className={cx("warm")}>正在枯萎</El>
              ) : null}
              {item.flowering ? (
                <El tag="text">已开花</El>
              ) : null}
              {item.readOnly ? (
                <El tag="text">仅观察</El>
              ) : null}
              {item.watered && item.owner_returned ? (
                <El tag="text">树主已回访</El>
              ) : null}
            </El>
          </El>
          <El tag="text" className={cx("arrow")}>›</El>
        </El>
      ))}
      {p.view.more ? (
        <El tag="button" className={cx("link")} onTap={bind("showMore")}>查看更多</El>
      ) : null}
    </>
  );
}

export default function View({ d, bind, cx, self }) {
  return (
    <>
      {d.cursor.panel === 'plant' ? (
        <El tag="view" className={cx("forest planting")}>
          <El tag="view" className={cx("ar-camera")}>
            <Use path="components/forest-plane/index" owner={self} id="forest-plane" active={d.cameraActive} draft={d.sapling} busy={d.busy || d.retryPlant} committed={!!d.plantedId || d.localTree} onStatus={bind("onPlaneStatus")} onMiss={bind("missPlane")} onCommittedtap={bind("showPlanted")} onTreeopen={bind("onNearbyTree")} />
          </El>
          <El tag="view" className={cx("ar-top")}>
            {d.simulated ? (
              <El tag="view" className={cx("line")}>
                <El tag="view" className={cx("ar-locus row")}>开发者工具 · 模拟平面，仅供体验</El>
                {d.view ? (
                  <El tag="button" className={cx("small")} onTap={bind("changeTab")} dataset={{ tab: "discover" }}>林路地图</El>
                ) : null}
              </El>
            ) : d.view ? (
              <El tag="view" className={cx("line")}>
                <El tag="button" className={cx("ar-tag stretch")} disabled={d.busy || d.retryPlant} onTap={bind("changeTab")} dataset={{ tab: "discover" }}>
                  <El tag="image" mode="aspectFit" src="/assets/forest.svg" />
                  <El tag="text">{d.names[d.selected]}{" · 地图"}</El>
                </El>
                <El tag="button" className={cx("ar-tag")} disabled={d.busy || d.retryPlant} onTap={bind("changeTab")} dataset={{ tab: "mine" }}>
                  我的林子
                  {d.view.unread || d.view.invites ? (
                    <El tag="text" className={cx("dot")} />
                  ) : null}
                </El>
              </El>
            ) : (
              <El tag="view" className={cx("ar-locus row")}>{d.loading ? '正在查找附近的林路…' : '仅本次体验 · 扫码参加活动后可公开种植'}</El>
            )}
          </El>
          <El tag="scroll-view" scrollY={true} className={cx(`ar-bottom ${d.phase === 'error' ? 'ar-error' : d.simulated ? 'ar-trial' : ''}`)} enhanced={true} showScrollbar={false}>
            <El tag="view" className={cx("ar-tray")}>
              {!d.plantedId && !d.localTree && !d.retryPlant ? (
                <El tag="view" className={cx(`ar-hint ${d.phase === 'error' ? 'camera-error' : ''}`)} ariaLive="polite">
                  <El tag="view" className={cx(`aim ${d.phase}`)} ariaHidden="true" />
                  <El tag="text" className={cx("stretch")}>{d.planeMessage}</El>
                  {d.phase === 'placed' || d.phase === 'lost' ? (
                    <El tag="button" className={cx("link")} disabled={d.busy} onTap={bind("resetPlane")}>重新选点</El>
                  ) : null}
                </El>
              ) : null}
              {d.problem ? (
                <El tag="view" className={cx("ar-warning")}>{d.problem}</El>
              ) : null}
              {d.retryPlant ? (
                <>
                  <El tag="view" className={cx("topic")}>种植结果待确认</El>
                  <El tag="view" className={cx("meta")}>将核对刚才的落点，不会重复种植。</El>
                  <El tag="button" className={cx("primary")} loading={d.busy} disabled={d.busy} onTap={bind("submit")}>重新确认</El>
                </>
              ) : d.plantedId ? (
                <>
                  <El tag="view" className={cx("line")}>
                    <El tag="view" className={cx("topic ar-ellipsis stretch")}>{d.greeted ? '你的话已挂在树上' : '记忆树已种下'}</El>
                    <El tag="button" className={cx("link")} onTap={bind("showPlanted")} disabled={d.busy}>查看详情</El>
                  </El>
                  {d.greeted ? (
                    <El tag="view" className={cx("meta greeted")}>路过的人能看到，也能回应你。新回应会出现在「我的林子」。</El>
                  ) : (
                    <El tag="view" className={cx("row message-entry")}>
                      <El tag="input" className={cx("field stretch")} value={d.text} maxlength={d.config.maxLength || 280} placeholder="给路过的人留一句话…" confirmType="send" cursorSpacing="24" onInput={bind("edit")} onConfirm={bind("submit")} disabled={d.busy} dataset={{ field: "text" }} />
                      <El tag="button" className={cx("primary")} onTap={bind("submit")} loading={d.busy} disabled={d.busy || !d.text}>发送</El>
                    </El>
                  )}
                  <El tag="view" className={cx("actions")}>
                    <El tag="button" className={cx("secondary")} openType="share">请朋友来看</El>
                    <El tag="button" className={cx(d.greeted ? 'primary' : 'secondary')} onTap={bind("nextTree")} disabled={d.busy}>再种一棵</El>
                  </El>
                </>
              ) : d.localTree ? (
                <>
                  <El tag="view" className={cx("topic")}>体验树已种下</El>
                  <El tag="view" className={cx("meta")}>只在本次 AR 中可见，退出相机后消失。</El>
                  <El tag="view" className={cx("actions")}>
                    {d.view ? (
                      <El tag="button" className={cx("secondary")} onTap={bind("changeTab")} dataset={{ tab: "discover" }}>查看地图</El>
                    ) : null}
                    <El tag="button" className={cx("primary")} onTap={bind("nextTree")} disabled={d.busy}>再种一棵</El>
                  </El>
                </>
              ) : d.phase === 'error' ? (
                <>
                  <El tag="view" className={cx("topic")}>打开相机，在平面上种树</El>
                  <El tag="view" className={cx("meta")}>需要相机权限和支持空间追踪的手机。你仍可从地图查看附近的记忆树。</El>
                  <El tag="view" className={cx("actions")}>
                    <El tag="button" className={cx("secondary")} openType="openSetting">权限设置</El>
                    <El tag="button" className={cx("primary")} onTap={bind("retryCamera")}>重新打开相机</El>
                  </El>
                </>
              ) : d.phase !== 'placed' ? (
                <>
                  {d.nearbyHint && d.phase !== 'lost' ? (
                    <El tag="view" className={cx("line meta")}>
                      <El tag="text" className={cx("stretch")}>{d.nearbyHint}</El>
                      {d.nearby.length ? (
                        <El tag="picker" range={d.nearbyOptions || d.nearby} rangeKey="label" onTap={bind("holdNearby")} onCancel={bind("releaseNearby")} onChange={bind("selectNearby")} disabled={d.busy}>
                          <El tag="view" className={cx("nearby-link")}>附近列表 ⌄</El>
                        </El>
                      ) : d.gpsUnavailable ? (
                        <El tag="button" className={cx("link")} openType="openSetting" onOpensetting={bind("retryNearby")}>定位设置</El>
                      ) : null}
                    </El>
                  ) : null}
                  {!d.nearbyHint ? (
                    <El tag="view" className={cx("meta")}>在安全处停步，对准地面或桌面。</El>
                  ) : null}
                  <El tag="button" className={cx("primary")} onTap={bind("lockCenter")} disabled={d.phase !== 'ready' || d.busy}>
                    {d.phase === 'ready' ? '在光圈处预览' : d.phase === 'occupied' ? '请换个落点' : d.phase === 'lost' ? '等待追踪恢复' : '寻找水平面…'}
                  </El>
                </>
              ) : !d.simulated && d.view ? (
                <>
                  <El tag="view" className={cx("meta")}>记忆树和落点会在本活动中公开。</El>
                  <El tag="view" className={cx("actions")}>
                    <El tag="button" className={cx("secondary")} onTap={bind("keepLocalTree")} disabled={d.busy}>仅本次体验</El>
                    <El tag="button" className={cx("primary")} onTap={bind("submit")} loading={d.busy} disabled={d.busy || d.loading}>种在这里</El>
                  </El>
                </>
              ) : (
                <>
                  <El tag="view" className={cx("meta")}>体验树退出相机后消失。</El>
                  <El tag="button" className={cx("primary")} onTap={bind("keepLocalTree")} disabled={d.busy || (!d.simulated && d.loading)}>
                    种在这里 · 仅本次体验
                  </El>
                </>
              )}
            </El>
          </El>
        </El>
      ) : (
        <El tag="view" className={cx(`forest panel-${d.cursor.panel}`)}>
          <El tag="view" className={cx("bar")}>
            {d.cursor.panel !== 'browse' ? (
              <El tag="button" className={cx("link")} onTap={bind("back")} disabled={d.busy}>‹ 返回</El>
            ) : d.names.length && d.view ? (
              <El tag="picker" className={cx("stretch")} range={d.names} value={d.selected} onChange={bind("chooseActivity")} disabled={d.busy || d.loading}>
                <El tag="view" className={cx("name")}>{d.names[d.selected]}{" "}{d.names.length > 1 ? '⌄' : ''}</El>
              </El>
            ) : null}
            {d.view && d.cursor.panel === 'browse' ? (
              <El tag="button" className={cx("profile")} onTap={bind("profile")} ariaLabel="修改我的印记">
                <MarkTemplate p={{m:d.view.me,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
              </El>
            ) : null}
          </El>
          {d.problem ? (
            <El tag="view" className={cx("notice")} ariaLive="polite">
              <El tag="view">{d.problem}</El>
              <El tag="view" className={cx("row")}>
                <El tag="button" className={cx("link")} onTap={bind("refresh")} disabled={d.busy || d.loading}>刷新</El>
                {d.needsPermission ? (
                  <El tag="button" className={cx("link")} openType="openSetting">权限设置</El>
                ) : null}
              </El>
            </El>
          ) : null}
          {d.partial ? (
            <El tag="view" className={cx("meta")}>部分团队未加载，请下拉刷新。</El>
          ) : null}
          {!d.view ? (
            <>
              {d.loading ? (
                <El tag="view" className={cx("blank")}>正在寻找林路…</El>
              ) : d.loaded && !d.problem ? (
                <El tag="view" className={cx("blank")}>
                  还没有可参与的林路。
                  <El tag="view">请扫码进入已开放林路的地图。</El>
                </El>
              ) : d.names.length ? (
                <>
                  <El tag="view" className={cx("section")}>现在可以去的林路</El>
                  <El tag="view" className={cx("filters")}>
                    {(d.names || []).map((item, index) => (
                      <El tag="button" key={item.index} onTap={bind("chooseActivity")} dataset={{ index: index }}>{item}</El>
                    ))}
                  </El>
                </>
              ) : null}
            </>
          ) : d.cursor.panel === 'browse' ? (
            <>
              <El tag="view" className={cx("tabs")}>
                <El tag="button" className={cx(d.cursor.tab === 'discover' ? 'chosen' : '')} onTap={bind("changeTab")} dataset={{ tab: "discover" }}>
                  发现
                </El>
                <El tag="button" className={cx(d.cursor.tab === 'mine' ? 'chosen' : '')} onTap={bind("changeTab")} dataset={{ tab: "mine" }}>
                  我的林子
                  {d.view.unread || d.view.invites ? (
                    <El tag="text" className={cx("dot")} />
                  ) : null}
                </El>
              </El>
              {d.cursor.tab === 'discover' ? (
                <>
                  <El tag="view" className={cx("line heading")}>
                    <El tag="view">
                      <El tag="view" className={cx("title")}>林间漫步</El>
                      <El tag="view" className={cx("meta")}>{d.view.sites.length}{" 处地点　"}{d.view.treeCount}{" 棵树"}</El>
                    </El>
                    <El tag="button" className={cx("small")} onTap={bind("locate")} disabled={d.busy}>
                      {d.accuracy ? '刷新位置 ±' + d.accuracy + 'm' : '定位附近'}
                    </El>
                  </El>
                  {d.view.map ? (
                    <El tag="map" className={cx("map")} latitude={d.view.map.latitude} longitude={d.view.map.longitude} scale="16" markers={d.view.map.markers} circles={d.view.map.circles} showLocation={d.accuracy > 0} onMarkertap={bind("marker")} onCallouttap={bind("marker")} />
                  ) : null}
                  {d.view.map ? (
                    <El tag="view" className={cx("key")}>
                      <El tag="text">● 树与地点</El>
                      <El tag="text">● 仅观察</El>
                      <El tag="text">● 禁种</El>
                      {d.scope ? (
                        <El tag="text">○ 活动范围</El>
                      ) : null}
                    </El>
                  ) : null}
                  {d.view.sites.length ? (
                    <El tag="view" className={cx("line")}>
                      <El tag="picker" className={cx("stretch")} range={d.view.sites} rangeKey="name" onChange={bind("selectSite")}>
                        <El tag="view" className={cx("field")}>
                          {d.view.activeSite ? d.view.activeSite.name + '　' + d.view.activeSite.distance : '按地点查看树'}{"　⌄"}
                        </El>
                      </El>
                      {d.cursor.pointId ? (
                        <El tag="button" className={cx("link")} onTap={bind("clearSite")}>全部</El>
                      ) : null}
                    </El>
                  ) : null}
                  {d.view.activeSite ? (
                    <El tag="view" className={cx("meta")}>
                      {d.view.activeSite.radius ? (
                        <El tag="text">{d.view.activeSite.zoneLabel}{" · 半径 "}{d.view.activeSite.radius}{" 米"}</El>
                      ) : null}
                      {d.view.activeSite.description ? (
                        <El tag="view">{d.view.activeSite.description}</El>
                      ) : null}
                    </El>
                  ) : null}
                  <El tag="view" className={cx("meta")}>在活动范围内找一块平面就能种树，请避开观察区和禁种区。</El>
                  <El tag="view" className={cx("actions")}>
                    <El tag="button" className={cx("primary")} onTap={bind("plant")} disabled={d.busy}>AR 种树</El>
                  </El>
                  <El tag="view" className={cx("line section")}>
                    <El tag="text">记忆树</El>
                    <El tag="text" className={cx("meta")}>{d.view.total}{" 棵"}</El>
                  </El>
                  <ItemsTemplate p={{view:d.view,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
                  {!d.view.total ? (
                    <El tag="view" className={cx("blank")}>这里还没有可见的记忆树。</El>
                  ) : null}
                </>
              ) : (
                <>
                  <El tag="view" className={cx("line heading")}>
                    <El tag="view">
                      <El tag="view" className={cx("title")}>我的林子</El>
                      <El tag="view" className={cx("meta")}>
                        {d.view.unread || d.view.invites ? d.view.unread + ' 条新动态　' + d.view.invites + ' 个共管邀请' : '有人回应你的树或留言时，会出现在这里'}
                      </El>
                    </El>
                    <El tag="button" className={cx("small")} onTap={bind("quick")} disabled={d.busy || d.view.me.present} dataset={{ action: "presence" }}>
                      {d.view.me.present ? '在场中' : '点亮在场'}
                    </El>
                  </El>
                  {(d.view.notices || []).map((item, index) => (
                    <El tag="view" key={item} className={cx("notice")}>{item}</El>
                  ))}
                  <El tag="view" className={cx("filters")}>
                    <El tag="button" className={cx(d.cursor.mineGroup === 'own' ? 'selected' : '')} onTap={bind("group")} dataset={{ id: "own" }}>我种的</El>
                    <El tag="button" className={cx(d.cursor.mineGroup === 'water' ? 'selected' : '')} onTap={bind("group")} dataset={{ id: "water" }}>
                      我浇过的
                    </El>
                    <El tag="button" className={cx(d.cursor.mineGroup === 'replied' ? 'selected' : '')} onTap={bind("group")} dataset={{ id: "replied" }}>
                      我留言的
                    </El>
                    <El tag="button" className={cx(d.cursor.mineGroup === 'shared' ? 'selected' : '')} onTap={bind("group")} dataset={{ id: "shared" }}>
                      共同照料
                    </El>
                  </El>
                  <ItemsTemplate p={{view:d.view,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
                  {!d.view.total ? (
                    <El tag="view" className={cx("blank")}>
                      这里还没有树。
                      <El tag="button" className={cx("link")} onTap={bind("changeTab")} dataset={{ tab: "discover" }}>去林间看看</El>
                    </El>
                  ) : null}
                  {d.view.people.length ? (
                    <El tag="view" className={cx("section")}>在我的树上留下印记的人</El>
                  ) : null}
                  <El tag="view" className={cx("filters")}>
                    {(d.view.people || []).map((item, index) => (
                      <El tag="button" key={item.id} onTap={bind("person")} dataset={{ id: item.id }}>
                        <MarkTemplate p={{m:item,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
                      </El>
                    ))}
                  </El>
                  <El tag="view" className={cx("meta foot")}>印记跟随本机的匿名标识，清除缓存或更换设备后无法管理原来的树。</El>
                </>
              )}
            </>
          ) : d.cursor.panel === 'person' ? (
            <>
              <El tag="view" className={cx("title")}>
                <MarkTemplate p={{m:d.view.person,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
                {" 的公开树"}
              </El>
              <ItemsTemplate p={{view:d.view,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
              {!d.view.total ? (
                <El tag="view" className={cx("blank")}>这个印记还没有公开的树。</El>
              ) : null}
            </>
          ) : d.cursor.panel === 'tree' && d.view.current ? (
            <>
              <El tag="view" className={cx("hero")}>
                <Use path="components/forest-view/index" owner={self} model={d.view.preview}>
                  <El tag="view" className={cx("hero-top")}>
                    <StaticTreeTemplate p={{tree:d.view.current,canopy:d.view.canopy}} bind={bind} cx={cx} self={self} />
                  </El>
                </Use>
                <El tag="view" className={cx("hero-info")}>
                  <El tag="view" className={cx("meta")}>{d.view.current.title}{" · "}{d.view.current.point}{" "}{d.view.current.distance}</El>
                  <El tag="view" className={cx("row")}>
                    <El tag="button" className={cx("link")} onTap={bind("person")} dataset={{ id: d.view.current.author.id }}>
                      <MarkTemplate p={{m:d.view.current.author,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
                    </El>
                    <El tag="text" className={cx("meta stretch")}>{d.view.current.since}{" 种下"}</El>
                    <El tag="button" className={cx("link")} openType="share">分享</El>
                    <El tag="button" className={cx("link")} onTap={bind("manageEntry")} disabled={d.busy} ariaLabel="这棵树的更多操作" dataset={{ id: d.view.current.id }}>
                      更多
                    </El>
                  </El>
                  <El tag="view" className={cx("line")}>
                    <El tag="text">{"成长 "}{d.view.current.growthPercent}%</El>
                    <El tag="text" className={cx("warm")}>{d.view.current.wilted ? '正在枯萎' : d.view.current.flowering ? '花期中' : ''}</El>
                  </El>
                  <El tag="view" className={cx("meter")}>
                    <El tag="view" style={`width:${d.view.current.growthPercent}%`} />
                  </El>
                  <El tag="view" className={cx("line")}>
                    <El tag="text" className={cx("meta stretch")}>{"上次互动 "}{d.view.current.time}</El>
                    {!d.view.current.readOnly ? (
                      <El tag="button" className={cx("small")} onTap={bind("quick")} disabled={d.busy || d.view.current.watered_today} dataset={{ action: "water" }}>
                        {d.view.current.watered_today ? '今天已浇水' : d.view.current.wilted ? '浇水救活' : '浇水'}
                      </El>
                    ) : null}
                  </El>
                  {!d.view.current.readOnly ? (
                    <El tag="view" className={cx("line")} ariaLive="polite">
                      <El tag="view" className={cx("meta stretch")}>
                        {d.view.here.length ? (
                          <>
                            此刻也在树下：
                            {(d.view.here || []).map((item, index) => (
                              <El tag="view" key={item.id} className={cx("peer")}>
                                <MarkTemplate p={{m:item,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
                              </El>
                            ))}
                          </>
                        ) : (
                          <>
                            {d.view.me.present ? '暂时只有你，有人点亮就会出现在这里' : '到了树下？点亮后能看到同在这里的人'}
                          </>
                        )}
                      </El>
                      <El tag="button" className={cx("small")} onTap={bind("quick")} disabled={d.busy || d.view.me.present} dataset={{ action: "presence" }}>
                        {d.view.me.present ? '在场中' : '点亮在场'}
                      </El>
                    </El>
                  ) : null}
                  {d.view.current.anniversary ? (
                    <El tag="view" className={cx("warm")}>今天是这棵树的周年纪念日</El>
                  ) : null}
                </El>
              </El>
              <El tag="view" className={cx("section")}>{"留言 · "}{d.view.current.leaf_count}</El>
              {d.view.current.readOnly ? (
                <El tag="view" className={cx("notice")}>这里现在是观察区，只可阅读。</El>
              ) : (
                <>
                  <El tag="view" id="message" className={cx("row message-entry")}>
                    <El tag="input" className={cx("field stretch")} value={d.text} maxlength={d.config.maxLength || 280} placeholder={d.scope ? '写一句话，发送时验证位置' : d.view.current.mine ? '给路过的人留一句话…' : '和 ' + d.view.current.author.code + ' 打个招呼…'} confirmType="send" cursorSpacing="16" focus={d.typing} onInput={bind("edit")} onBlur={bind("stopTyping")} onConfirm={bind("submit")} disabled={d.busy} dataset={{ field: "text" }} />
                    <El tag="button" className={cx("primary")} onTap={bind("submit")} disabled={d.busy || !d.text}>发送</El>
                  </El>
                  {!d.text ? (
                    <>
                      {d.view.openers.length ? (
                        <El tag="view" className={cx("filters")}>
                          {(d.view.openers || []).map((item, index) => (
                            <El tag="button" key={item} onTap={bind("suggest")} disabled={d.busy} dataset={{ text: item }}>{item}</El>
                          ))}
                        </El>
                      ) : null}
                      <El tag="view" className={cx("line meta")}>
                        <El tag="view" className={cx("stretch")}>
                          {"匿名留言，署名 "}
                          <MarkTemplate p={{m:d.view.me,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
                        </El>
                        <El tag="button" className={cx("link")} onTap={bind("profile")} disabled={d.busy}>换个印记</El>
                      </El>
                    </>
                  ) : null}
                </>
              )}
              {d.view.current.unread ? (
                <El tag="view" className={cx("line")}>
                  <El tag="text" className={cx("meta")}>{d.view.current.unread}{" 条新动态"}</El>
                  <El tag="button" className={cx("link")} onTap={bind("quick")} dataset={{ action: "read" }}>标记已读</El>
                </El>
              ) : null}
              {(d.view.leaves || []).map((item, index) => (
                <El tag="view" key={item.id} className={cx("leaf")}>
                  <El tag="view" className={cx("line")}>
                    <El tag="button" className={cx("link")} onTap={bind("person")} dataset={{ id: item.author.id }}>
                      <MarkTemplate p={{m:item.author,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
                    </El>
                    <El tag="text" className={cx("meta stretch")}>{item.date}</El>
                    <El tag="button" className={cx("link")} onTap={bind("manageEntry")} disabled={d.busy} ariaLabel="这条留言的更多操作" dataset={{ id: item.id }}>
                      更多
                    </El>
                  </El>
                  {item.sealed ? (
                    <El tag="view" className={cx("warm")}>{item.opens}{" 后可见"}</El>
                  ) : (
                    <>
                      <El tag="view" className={cx("body")}>
                        <El tag="text" userSelect={true}>{item.content}</El>
                      </El>
                      {item.media_url && item.media_type === 'image' ? (
                        <El tag="image" className={cx("photo")} src={item.media_url} mode="aspectFill" onTap={bind("preview")} dataset={{ src: item.media_url }} />
                      ) : null}
                      {item.media_url && item.media_type === 'audio' ? (
                        <El tag="button" className={cx("small")} onTap={bind("audio")} dataset={{ src: item.media_url }}>
                          {d.playing === item.media_url ? '停止语音' : '播放语音'}
                        </El>
                      ) : null}
                      {!item.own && !d.view.current.readOnly ? (
                        <El tag="button" className={cx("link reply")} onTap={bind("reply")} disabled={d.busy} dataset={{ code: item.author.code }}>回复</El>
                      ) : null}
                    </>
                  )}
                </El>
              ))}
              {!d.view.leaves.length ? (
                <El tag="view" className={cx("blank")}>还没有人留言，你可以是第一个。</El>
              ) : null}
              {d.view.moreLeaves ? (
                <El tag="button" className={cx("link")} onTap={bind("showMore")}>更早的留言</El>
              ) : null}
              {!d.view.current.readOnly ? (
                <>
                  {d.view.current.partner || d.view.current.invitedMe || (d.view.current.mine && d.view.current.invited) || d.view.partnerOptions.length ? (
                    <El tag="view" className={cx("section")}>共同照料</El>
                  ) : null}
                  {d.view.current.partner ? (
                    <El tag="view" className={cx("line")}>
                      <MarkTemplate p={{m:d.view.current.partner,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
                      {d.view.current.mine || d.view.current.partnerMe ? (
                        <El tag="button" onTap={bind("quick")} className={cx("link")} dataset={{ action: "leave" }}>结束共管</El>
                      ) : null}
                    </El>
                  ) : d.view.current.invitedMe ? (
                    <El tag="view">
                      <El tag="view" className={cx("meta")}>树主邀请你一起照料这棵树。</El>
                      <El tag="view" className={cx("actions")}>
                        <El tag="button" className={cx("primary")} onTap={bind("quick")} dataset={{ action: "accept" }}>接受邀请</El>
                        <El tag="button" className={cx("secondary")} onTap={bind("quick")} dataset={{ action: "decline" }}>谢绝</El>
                      </El>
                    </El>
                  ) : d.view.current.invited && d.view.current.mine ? (
                    <El tag="view" className={cx("line")}>
                      <El tag="view" className={cx("meta")}>{"等待 "}{d.view.current.invited.code}{" 接受邀请"}</El>
                      <El tag="button" className={cx("link")} onTap={bind("quick")} dataset={{ action: "leave" }}>撤销邀请</El>
                    </El>
                  ) : d.view.partnerOptions.length ? (
                    <El tag="view" className={cx("filters")}>
                      {(d.view.partnerOptions || []).map((item, index) => (
                        <El tag="button" key={item.id} onTap={bind("quick")} dataset={{ action: "invite", id: item.id }}>
                          {"邀请 "}
                          <MarkTemplate p={{m:item,colors:d.colors,shapes:d.shapes}} bind={bind} cx={cx} self={self} />
                        </El>
                      ))}
                    </El>
                  ) : null}
                </>
              ) : null}
            </>
          ) : d.cursor.panel === 'profile' ? (
            <>
              <El tag="view" className={cx("title")}>我的印记</El>
              <El tag="view" className={cx("badge")} style={`color:${d.colors[d.color]}`}>{d.shapes[d.shape]}{" "}{d.code}</El>
              <El tag="view" className={cx("section")}>色叶</El>
              <El tag="view" className={cx("filters")}>
                {(d.colorList || []).map((item, index) => (
                  <El tag="button" key={item} onTap={bind("choose")} ariaLabel={d.labels[item]} className={cx(`paint ${d.color === item ? 'picked' : ''}`)} style={`color:${d.colors[item]}`} dataset={{ field: "color", value: item }}>
                    ●
                  </El>
                ))}
              </El>
              <El tag="view" className={cx("section")}>叶形</El>
              <El tag="view" className={cx("filters")}>
                {(d.shapeList || []).map((item, index) => (
                  <El tag="button" key={item} onTap={bind("choose")} ariaLabel={d.labels[item]} className={cx(`paint ${d.shape === item ? 'picked' : ''}`)} style={`color:${d.colors[d.color]}`} dataset={{ field: "shape", value: item }}>
                    {d.shapes[item]}
                  </El>
                ))}
              </El>
              <El tag="view" className={cx("section")}>短印</El>
              <El tag="input" className={cx("field")} value={d.code} maxlength="6" onInput={bind("edit")} placeholder="2 至 3 个字" disabled={d.busy} dataset={{ field: "code" }} />
              <El tag="view" className={cx("meta")}>印记会显示在地图、记忆树和叶片上。请使用代号，避免填写真实姓名。</El>
              <El tag="button" className={cx("primary confirm")} onTap={bind("submit")} loading={d.busy} disabled={d.busy}>保存印记</El>
            </>
          ) : null}
        </El>
      )}
    </>
  );
}
