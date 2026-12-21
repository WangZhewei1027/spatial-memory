# 匹配点与图像识别

小程序在设备端用 MediaPipe 图像嵌入模型比对相机帧与参考图；服务端只按 GPS 返回当前合集附近的参考图，并在客户端确认命中后返回挂载在该目标上的投放。相机图像不上传。识别表示附近地点匹配，不提供相机 6DoF 或厘米级 AR 重定位。客户端流程见小程序仓库 `docs/anchor-recognition.md`，接口字段见 [小程序接口](../miniapp/miniapp-api.md#识别参考图与内容)。

## 素材、投放与参考图

匹配点是 `file_type="anchor"` 的团队素材，参考图片来自 `asset_resource` 的 reference 资源（序号 0 起，最多 5 张；旧数据回退到 primary#0）。地理位置是素材自身唯一的坐标（`asset.location`，WGS84，不含高度），在识别目标编辑器中设置，挂载它的所有地图共用（[ADR 0002](../adr/0002-recognition-target-locations.md)）。识别目标本身不投放到地图（[ADR 0003](../adr/0003-mount-team-recognition-targets.md)）：内容投放通过 `anchor_id` 挂载匹配点素材 ID，可挂载本团队任一未归档的目标，不需要先把目标加入地图；已挂载的目标归档后继续生效。目标没有坐标时，编辑器标明挂载内容在小程序识别时暂不显示。挂载了目标的内容，自身坐标只在 `gps` 模式下使用。

识别目标在 `/manage/anchors` 独立创建与管理，导航位于活动和场景之间。名称、参考图、副本、归档/恢复和使用记录属于团队素材；地图中的内容从团队目标中选择挂载；地图以只读标记显示被挂载目标的坐标，点击标记在侧栏查看坐标和本地图挂载的内容，修改坐标链接到识别目标编辑器。创建匹配点素材、上传参考图和在地图内容中挂载是不同操作。浏览器上传 JPEG/PNG/WebP 原图（最多 32 MiB），服务端以最长边 1280px、JPEG quality 65 和 256 KiB 预算压缩，必要时降为 1024px / quality 50；透明图保留 PNG，最终上限 4 MiB。参考图集合与顺序决定 `reference_version`，换图后客户端会拿到新版本并重新计算特征。`reference_version` 同时包含素材 `updated_at`；数据库触发器在只修改坐标时保留 `updated_at`，因此移动目标不会让客户端重新计算特征或收到 409。

识别候选是未归档团队、未归档合集中至少有一条开启（active）内容投放挂载、已设置坐标且坐标在 GPS 范围内的识别目标，`distance_meters` 由目标坐标计算，`name` 是目标自己的名称。候选的 `id` 是匹配点素材 ID；内容响应里 `assets[].id` 是挂载内容的 **Placement ID**。响应包含当前素材/场景内容及投放参数，不返回数据库实体或固定版本。

## 接口边界

| 接口 | 访问方式与作用 |
| --- | --- |
| `POST /api/miniapp/anchors/candidates` | 匿名 JSON，GPS 与 `workspace_id`；返回附近参考图及 `reference_version` |
| `POST /api/miniapp/anchors/content` | 匿名 JSON，同样 GPS，加 `anchor_id`、`reference_version`；重新检查范围后返回本地图挂载该目标的开启投放 |
| `POST /api/miniapp/anchors/recognize` | 已退役的图片上传入口，固定返回 410 `recognition_retired`，不调用任何模型 |
| `GET /api/assets/<anchor_id>/matching` | 公开状态读取：`{status:"ready"|"missing_image", engine:"on_device"}`；兼容 POST 行为相同 |

`proxy.ts` 放行 `matching` 状态路径；匹配点素材创建和编辑仍通过正常团队内容接口鉴权。服务端不再生成或保存云端特征，也不需要模型服务配置。

## 请求与匹配规则

GPS 字段为 `latitude`/`longitude`（WGS84）、`accuracy`（0～100 米）、`gps_timestamp`（过去 30 秒内的 Unix 毫秒）和固定的 `coordinate_system:"wgs84"`。候选半径为 `min(200, max(75, 2 × accuracy))` 米；超过 200 个候选返回 422，客户端分批扫描，不静默截断。

`content` 重新读取当前候选：目标离开 GPS 范围、本地图不再有开启的挂载内容、删除或作用域归档返回 404，参考图版本变化返回 409。相似度阈值、连续确认和竞争候选处理都在客户端完成；设备自报的命中不是认证或打卡凭证。

## 限流与错误

候选与内容接口共用计数：每合集每设备 60 次/分钟（合法 `X-Client-Id`，否则按 IP），每合集共享 3000 次/分钟，均为进程内计数，超限返回 429。参数错误 400；精确状态以 [识别路由](../../app/api/miniapp/anchors/candidates/route.ts) 和 `lib/anchor/recognition.server.ts` 为准。

## 坐标迁移

`20261203000000_anchor_owned_locations.sql` 把坐标从识别目标投放移到素材。迁移前先运行只读检查，报告含私有坐标，权限 0600、拒绝覆盖：

```bash
DATABASE_URL=... node --import tsx scripts/db/anchor-location-preflight.ts --output /private/path/anchor-locations.json
```

- 同一目标未归档投放的坐标两两相距超过 20 米（远小于 75 米的最小候选半径）即为冲突，迁移停止。团队保留其中一个坐标（归档其余投放），或在库中复制出新的识别目标、补拍对应点位的参考图并改挂内容。
- 没有冲突时，目标坐标取最近更新的开启投放；没有未归档的有坐标投放时取最近更新的已归档投放；都没有坐标的目标标为未设置坐标。
- 同一地图对同一目标的多条未归档投放合并为一条关联：保留开启的那条（其次最近更新），其余归档。
- 原投放保留 ID、名称、状态、标签和挂载内容，只清除坐标与高度；原始行保存在 `migration_archive.anchor_location_source`。挂载内容自身的坐标不变。
- 迁移先于读取目标坐标的 Web 版本执行；小程序接口不变，无需配套发布。

## 取消地图关联

`20261203120000_mount_team_recognition_targets.sql` 取消地图与识别目标之间的关联（[ADR 0003](../adr/0003-mount-team-recognition-targets.md)）。迁移不会因冲突停止；迁移前可运行只读报告，列出将被暂停的内容和将丢弃的地图内显示名，权限 0600、拒绝覆盖：

```bash
DATABASE_URL=... node --import tsx scripts/db/anchor-association-preflight.ts --output /private/path/anchor-associations.json
```

- 识别方式不是 `gps` 的地图中，开启的内容若挂载在本地图没有开启关联的目标上（关联已暂停、已取消或从未关联），它目前不会被识别显示，迁移将其暂停，小程序看到的保持不变。`gps` 地图不改动。
- 所有识别目标投放归档：保留 ID 和标签，但不再出现在列表中，也不能编辑、复制或恢复。地图内显示名随之不再使用，小程序改用目标名称。
- 识别目标投放、它们的标签和被暂停内容的原始行保存在 `migration_archive.anchor_association_source`。
- 迁移先于不再读取关联的 Web 版本执行；小程序接口字段不变，无需配套发布。

## 验证

默认回归中的 `scripts/test-anchor-references.ts` 覆盖参考图顺序与版本，`scripts/test-anchor-attachments.ts` 覆盖挂载与解除时的投放状态和地图上的目标标记；集成测试 `scripts/test-content-model-services.ts` 检查换图后各合集的候选更新，以及目标坐标、跨合集挂载、由挂载内容决定的识别、归档目标和旧关联记录的处理；`scripts/test-anchor-owned-locations-migration.ts` 覆盖坐标迁移的冲突、取值、关联合并、快照和重复执行，`scripts/test-anchor-associations-migration.ts` 覆盖取消关联时的内容暂停、关联归档、快照和重复执行。它们不验证真机识别效果，联调仍需现场正负照片和小程序命中后的投放展示。
