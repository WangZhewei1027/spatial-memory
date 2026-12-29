# 场景 VPS 地图

地图在团队侧边栏的「定位地图」页（`/manage/vps`）管理。添加地图有两种办法：上传一段现场视频，云端自动生成，页面显示生成进度；或者在自己的电脑上用建图脚本生成，再上传得到的两个地图文件。两种办法用的是同一套建图步骤，地图质量相同。生成好的地图可以打开调整页，改位置、朝向和比例。创作者在场景编辑器项目栏打开「VPS 地图」，只从团队已生成的地图里选择。选中后可以对着彩色点云摆放素材、编辑时间轴。保存场景后，场景二维码使用所选地图定位。每次上传都会创建一张独立地图，同名地图可以并存。

## 从视频生成地图

接受 GoPro MAX 的 `.360` 原始文件，以及手机或全景相机导出的 MP4、MOV、M4V，单个文件最大 20 GB。上传时可以填房间层高：手机视频没有运动传感器数据，层高用来确定真实大小；`.360` 文件自带传感器数据，可以不填。

1. `POST /api/organizations/{团队}/vps-maps` 提交 `{ kind: "video", name, size, fileName, ceilingHeight? }`，得到地图版本 ID、12 小时有效的签名上传地址和必须携带的请求头。浏览器把视频直接传到私有桶。超过 512 MiB 的视频返回 `parts` 和 `partBytes`，按顺序对应每个 64 MiB 分片的签名 PUT 地址，末片按实际长度签名。浏览器同时上传最多三片，失败的分片最多重试两次。桶的 CORS 必须向站点公开 `ETag`。私有桶通过 `vps-incomplete-parts-7d` 规则清理 `vps/` 前缀下发起 7 天后仍未完成的分片上传，保留已合并的文件。
2. `POST …/vps-maps/{版本}/build` 大视频需提交按分片顺序排列的 `{ etags: [...] }`。服务器使用该版本保存的上传 ID 合并原片，核对总字节数。确认视频已到达，再把任务交给建图函数：视频的签名读取地址，以及 `status.json`、`index.bin`、`points.ply`、`points.json`、`preview.jpg` 的签名写入地址，有效期 12 小时。请求带 `X-Fc-Invocation-Type: Async`，函数计算立即应答，任务在后台运行。同一版本在任务存活期间重复请求不会再启动。
3. 建图函数运行相邻仓库的 `spatial-memory-mapping/mapping/cloud.py`：下载视频、抽帧、遮挡路人、COLMAP 稀疏重建、OpenMVS 稠密点云、自动对齐、写出索引和点云、用未参与建图的画面自测定位。它每 15 秒把进度写到 `status.json`，结束时写入结果或失败原因。函数只访问 `VPS_OSS_HOSTS` 列出的存储主机，不回调 Web。
4. `GET …/vps-maps?view=library` 和 `GET …/vps-maps/{版本}` 由 Web 服务端读取 `status.json`。状态为 `ready` 时记下点数和图像数并把版本标为就绪，为 `failed` 时记下失败原因。页面在有任务进行时每 5 秒查询一次，关掉页面不影响生成。超过 3 分钟没有新进度的任务显示为可能中断，可以重新生成。每次启动带一个 `attempt` 编号，旧任务留下的报告不会被当成新任务的进度。

生成的地图已经对齐：单位是米，Y 轴朝上，地面在 0，标定为单位变换。没有传感器数据也没有填层高的手机视频按拍摄高度估算大小，误差可能在 5% 以上，页面会提示到调整页核对。列表只列出就绪的地图、7 天内失败或进行中的任务，以及 12 小时内未传完的上传。不带 `view=library` 的列表仍然只返回就绪地图，场景编辑器和 CLI 用它。

## 上传本机建好的地图

相邻仓库 `spatial-memory-mapping` 的 `make_map.command` 在本机把视频建成地图，结果是 `output/index.bin`（手机定位用）和 `output/points.ply`（编辑器里的点云）。视频超出云端工作空间的上限时（见 `spatial-memory-mapping/deploy/vps-build/README.md`）走这条路，也可以一直用它。「添加地图」对话框的第二个页签接受这两个文件，拖入整个 `output` 文件夹也可以，其余文件会被忽略。

1. `POST /api/organizations/{团队}/vps-maps` 提交 `{ kind: "files", name, indexSize, pointsSize }`，得到地图版本 ID 和两组 12 小时有效的签名上传地址（`index`、`points`）。`index.bin` 最大 1.5 GB，`points.ply` 最多 400 万点。
2. 浏览器把两个文件直接传到私有桶。对象不可覆盖，长度参与签名。
3. `POST …/vps-maps/{版本}/complete`：Web 服务端分段读取存储里的两个文件，逐项核对，写入 `points.json`，再把版本标为就绪。这一步不经过导入工作进程，也不启动建图。

核对在 `lib/vps/map-files.ts`。`index.bin`：文件头，六个数组的名称、类型、顺序、位置和长度；图像数、点数、观测数互相吻合；视觉词和点坐标都是有限数值；每张图的观测区间从 0 开始、不减、止于观测总数；每条观测指向存在的点。`points.ply`：文件头与建图脚本写出的逐字相同，长度等于文件头加 15 字节 × 点数，坐标都是有限数值。任何一项不符都返回 400，版本保持未完成，文件不会被手机或编辑器读到。

定位服务直接映射这份索引，所以索引格式有三处要一起改：`spatial-memory-vps/deploy/vps/map_index.py` 的 `write_index` 和 `load_index`，以及这里的核对。

这样上传的地图已经对齐，标定为单位变换，没有俯视图和建图报告。未传完或没通过核对的上传在列表里保留 12 小时。

## 调整位置、朝向和比例

调整页（`/manage/vps/{版本}`）显示地图的点云、每格 1 米的地面网格和原点处 1.7 米高的立杆。工具有移动、旋转、缩放、量距离和定原点，数值也可以直接填写。旋转和缩放都以场景原点为中心。量距离是校正比例最准的办法：在点云上点两个点，填入它们的实际距离，比例随之改正。

保存时 `PATCH …/vps-maps/{版本}` 提交新标定和调整前的标定 `expectedCalibration`。服务端发现标定已被别人改过时返回 409，页面提示重新载入。标定属于地图版本：网页场景的参考点云、扫码返回给手机的 `vps.calibration` 都读同一条记录，所以保存后的位置和比例在手机下次打开场景时生效，绑定这张地图的所有场景一起变化，场景本身的内容和版本号不变。页面在保存前显示有多少个场景在用这张地图。

## 用 CLI 导入 COLMAP 包

网页上传视频或建图脚本生成的两个地图文件。其他来源的 COLMAP 重建仍可打成 ZIP 用 CLI 导入，接口不变。

ZIP 内放同一次重建的自包含 `database.db` 和 `sparse/0/`。数据库使用 COLMAP SIFT 特征；关闭写入并完成 SQLite checkpoint 或 backup 后打包。稀疏目录含 `cameras.bin`、`images.bin`、`points3D.bin`，多相机 rig 还包含配套的 `rigs.bin` 和 `frames.bin`。源包上限 1 GiB。完整源视频、照片和贴图留在制图设备上。

需要在编辑器辨认墙面、桌面和家具时，把同一次重建、同一坐标系的彩色稠密点云命名为 `dense.ply`，放在 ZIP 内与 `database.db` 同级。使用只含顶点的小端二进制 PLY，顶点含浮点 XYZ 和 8 位 RGB，可带法线等标量属性。超过 400 万点的点云先在本地降采样。办公室样例使用 OpenMVS 导出的 `office-dense-rgb.ply`，保留全部 2,933,753 个点。已有的纯稀疏包仍可导入，使用最多 60,000 个彩色特征点作为编辑参考。扫码定位始终使用稀疏重建和特征数据库。

导入时提交的标定里，原点是 Scene 原点在 COLMAP 坐标中的 XYZ，另有地图中的上方向、X 轴方向和每地图单位对应的米数。两个不同实物位置之间的实测米数除以两点在地图中的距离，可得到米制比例。坐标轴经正交化后构成右手系，Z = X × Y。编辑器将预览点云转换到这套坐标系。参与者手机使用同一标定计算整场演出的姿态。办公室样例可用会议桌底面中心和方向作为原点与轴，桌高估算的比例须和实测尺度分别记录。

## 存储与服务

运行 Web 前，在服务端配置 `VPS_OSS_BUCKET`、`VPS_WORKER_URL`、`VPS_WORKER_TOKEN`。OSS 签名复用本项目的 `OSS_REGION` 和阿里云 RAM 凭证。私有桶与公开素材桶使用不同桶名。私有工作进程的安装、`VPS_OSS_HOSTS` 和缓存设置见相邻仓库 `spatial-memory-vps/deploy/vps/README.md`。Web 与定位服务共用 Bearer 密钥，工作进程通过签名地址读写对象。部署前应用包括 `20261229000000_vps_large_videos.sql` 在内的全部迁移，并配套发布支持 VPS 的小程序。

从视频生成地图另需 `VPS_BUILD_URL` 和 `VPS_BUILD_TOKEN`，指向建图函数，并应用迁移 `20261224000000_vps_map_builds.sql`。未配置时上传后启动生成会返回 503，其余功能不受影响。本机联调可以运行 `VPS_BUILD_DETACH=1 python cloud.py serve`，把 `VPS_BUILD_URL` 设为 `http://127.0.0.1:8093`。

导入和定位可以分开部署。设置 `VPS_LOCALIZE_URL` 与 `VPS_LOCALIZE_TOKEN` 后，手机定位改用这个地址，生产环境是按请求自动扩容的函数计算。导入需要较大的磁盘，始终使用 `VPS_WORKER_URL`。去掉这两项并重建应用容器，定位就回到 `VPS_WORKER_URL`。`OSS_INTERNAL=true` 时，签给定位服务的地址使用 OSS 内网域名，所以 `VPS_OSS_HOSTS` 要包含内网主机名。浏览器上传和点云预览仍使用公网域名。

- **OSS** 按 `vps/{组织 ID}/{地图 ID}/{版本 ID}/` 存储 `source.zip`、`index.bin`、`points.json`。由视频生成的版本存储原视频 `source.360`（或 `.mp4`、`.mov`、`.m4v`）、进度 `status.json` 和俯视图 `preview.jpg`。直接上传的版本只有 `index.bin`、`points.ply` 和 `points.json`。稠密版本的 `points.json` 记录格式和预览点数，`points.ply` 存储二进制 XYZ 和 RGB。使用开启阻止公共访问的私有桶。为 Web RAM 授予对该桶的 `oss:GetBucketAcl` 和对桶内 `vps/*` 的 `oss:GetObject`、`oss:PutObject`。创建桶和配置 CORS 的管理员还需要相应的建桶与 CORS 权限。[阿里云建桶权限](https://help.aliyun.com/zh/oss/developer-reference/putbucket) · [CORS 权限及规则](https://help.aliyun.com/zh/oss/developer-reference/putbucketcors)
- **浏览器** 拿到团队写权限后申请 30 分钟有效的签名 PUT，按签名给定的 `Content-Type` 和 `x-oss-forbid-overwrite` 直接上传 ZIP。新桶的 CORS 允许实际编辑器 Origin 的 GET、PUT、HEAD，允许这两个请求头。源对象的长度也参与签名，由浏览器从上传文件设置。导入请求在索引和点云均写入后将版本标为就绪；处理响应中断可对同一版本重试。具有编辑权限的用户通过 5 分钟签名 GET 加载点云。
- **PostgreSQL** 的 `vps_map_version` 保存团队、地图、修订号、对象前缀、尺度与坐标轴、点数和就绪时间。Scene 通过复合外键绑定同一团队的版本，选择地图与演出内容共用场景乐观锁。同团队复制沿用地图版本；跨团队复制生成未绑定的演出副本，可选择目标团队的地图。
- **定位服务** 在本地磁盘缓存指定版本的紧凑索引，可同时打开多张地图。收到灰度帧后返回相机在该地图中的姿态。缓存淘汰后，下次查询只从私有 OSS 取回索引，不再下载源包。扫码端仅获得演出资源、版本 ID、标定和本次位姿。

## 用 CLI 导入和绑定

网页编辑器里的操作也可以用 [Web CLI](scene-agent.md) 完成，适合重复导入或脚本化搭建。完整命令见 CLI 仓库 `docs/usage.md` 的「VPS 地图」。

1. `POST /api/organizations/{团队}/vps-maps` 提交名称、ZIP 字节数和标定，得到地图版本 ID、签名上传地址和必须携带的请求头。
2. 用 PUT 把 ZIP 直接传到签名地址，再请求 `POST …/vps-maps/{版本}/complete`。263 MB 的办公室地图在线上导入用时 29 秒。
3. 保存场景后，用 `PATCH /api/scenes/{场景}` 提交 `expectedLockVersion` 和 `vpsMapVersionId` 完成绑定。

## 按实物摆放内容

绑定地图后，场景原点和三个轴就是标定时选的实物位置，单位是米，因此可以直接按实物坐标摆放。线上场景「办公室 · 纸飞机绕场」是一个完整例子：原点在会议桌面，Y 轴向上，大屏在 −Z 方向。换地图时不用重摆内容：给新地图算一组标定，把它放到旧地图在场景里的位置，做法和测量见工作区 `outputs/vps/office-show/README.md` 的「地图」。

- **先量再摆。** 把稠密点云换算到场景坐标，从俯视图和立面图读取桌沿、书架、大屏和投影仪的位置。点云里墙面、书架和门的偏转角一致，可以用来检查读数。
- **用实拍照片检查。** 重建里每张照片都有相机位姿。把 `scenes render` 的相机设成同一位姿，将渲染图叠到照片上，描边和实物是否重合一眼可见。
- **比例取决于标定。** 场景最初对着一张比例靠估算的地图摆放，标注的长度按约数写。2026-12-24 换成新流程建的地图，比例来自相机的运动传感器，两者相差 0.1%。
- **没有遮挡。** 播放器不识别真实物体，柜子和人后面的内容仍会画出来，主要内容放在观众能直接看到的地方。

## 扫码与验证

二维码继续使用组织 ID 和 Scene ID。新版小程序在 `POST /api/miniapp/scenes/preview` 发送 `supports_vps:true`。绑定地图的场景返回 `vps:{versionId,calibration}`。旧客户端请求此类场景收到 HTTP 426；普通场景仍可按观看位置放置。

`POST /api/miniapp/scenes/localize` 接收 `application/octet-stream` 的紧凑 gray8 帧。查询字段为 `organization_id,scene_id,version_id,frame_id,width,height,fx,fy,cx,cy`。已定位成功的手机附带 `refresh=1`，服务繁忙时先让给还没看到内容的人。Web 服务按已保存的活动场景查找地图，重验版本，核对工作进程的地图和帧回显。

HTTP 429 表示正在排队，503 表示地图正在载入或服务暂不可用，手机显示原因后自动重试。422 表示索引由旧版服务生成，需要创作者重新上传地图。工作进程的资源限额、排队规则和实测结果见 `spatial-memory-vps/deploy/vps/README.md`。

成功时返回 `map_from_camera`。工作进程在内点分布和景深足够、两组交错图块分别留出验证有效时，还可返回 `focal_candidate: {scale, map_from_camera}`。候选保持 fx/fy 比例，只在焦距同向偏差 1% 至 8% 时参与比较。手机在前两次成功取帧中找同尺寸、相近内参、15 秒内且比例差不超过 0.012 的佐证。缺少佐证或服务未提供候选时使用原结果。已采用修正的场景遇到同镜头偶尔缺一次候选时，先沿用本地追踪，避免两种结果来回切换。该信息不写入地图，旧地图无需重建。

手机用取图时的 VisionKit 位姿和投影对齐。采样前清空读回目标，避免 GPU 读取失败时沿用旧图。首次定位、丢失追踪后恢复、偏差超过 15 厘米或 3° 时，需两帧对同一个场景变换达成一致。以拍摄处为基准，位置小于 1.5 厘米且角度小于 0.35° 的微动保持原位。重新对齐时，位置线性移动，朝向沿最短弧旋转，历时 0.8 至 1.6 秒。SLAM 继续实时更新视角。滑动、转身和退出后重新进场的米制偏差需要在实物标记处验收。

Web 回归包括 `npm run test:integration` 的 VPS 路由与数据库用例。编辑器浏览器用例为 `scripts/test-scene-vps-editor.mjs`。Python 工作进程可用一张已有的办公室地图验证冷缓存定位，具体命令见其 README。云端验收还需核实源包匿名读取被拒、编辑器签名点云可读，以及清空测试缓存后从真实 OSS 恢复并定位。
