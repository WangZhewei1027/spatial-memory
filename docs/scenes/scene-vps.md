# 场景 VPS 地图

创作者在场景编辑器项目栏打开「VPS 地图」，选择团队已有地图，或上传一个本地处理好的 COLMAP ZIP。每次上传都会创建一张独立地图，同名地图可以并存。导入成功后，编辑器选中新地图，创作者可以对着彩色点云摆放素材、编辑时间轴。保存场景后，场景二维码使用所选地图定位。

## 文件及坐标

ZIP 内放同一次重建的自包含 `database.db` 和 `sparse/0/`。数据库使用 COLMAP SIFT 特征；关闭写入并完成 SQLite checkpoint 或 backup 后打包。稀疏目录含 `cameras.bin`、`images.bin`、`points3D.bin`，多相机 rig 还包含配套的 `rigs.bin` 和 `frames.bin`。源包上限 1 GiB。完整源视频、照片和贴图留在制图设备上。

需要在编辑器辨认墙面、桌面和家具时，把同一次重建、同一坐标系的彩色稠密点云命名为 `dense.ply`，放在 ZIP 内与 `database.db` 同级。使用只含顶点的小端二进制 PLY，顶点含浮点 XYZ 和 8 位 RGB，可带法线等标量属性。超过 400 万点的点云先在本地降采样。办公室样例使用 OpenMVS 导出的 `office-dense-rgb.ply`，保留全部 2,933,753 个点。已有的纯稀疏包仍可导入，使用最多 60,000 个彩色特征点作为编辑参考。扫码定位始终使用稀疏重建和特征数据库。

导入表单的原点是 Scene 原点在 COLMAP 坐标中的 XYZ，另填地图中的上方向、X 轴方向和每地图单位对应的米数。两个不同实物位置之间的实测米数除以两点在地图中的距离，可得到米制比例。坐标轴经正交化后构成右手系，Z = X × Y。编辑器将预览点云转换到这套坐标系。参与者手机使用同一标定计算整场演出的姿态。办公室样例可用会议桌底面中心和方向作为原点与轴，桌高估算的比例须和实测尺度分别记录。

## 存储与服务

运行 Web 前，在服务端配置 `VPS_OSS_BUCKET`、`VPS_WORKER_URL`、`VPS_WORKER_TOKEN`。OSS 签名复用本项目的 `OSS_REGION` 和阿里云 RAM 凭证。私有桶与公开素材桶使用不同桶名。私有工作进程的安装、`VPS_OSS_HOSTS` 和缓存设置见相邻仓库 `ai-location/deploy/vps/README.md`。Web 与定位服务共用 Bearer 密钥，工作进程通过签名地址读写对象。部署前应用迁移 `20261209000000_vps_map_versions.sql`，并配套发布支持 VPS 的小程序。

导入和定位可以分开部署。设置 `VPS_LOCALIZE_URL` 与 `VPS_LOCALIZE_TOKEN` 后，手机定位改用这个地址，生产环境是按请求自动扩容的函数计算。导入需要较大的磁盘，始终使用 `VPS_WORKER_URL`。去掉这两项并重建应用容器，定位就回到 `VPS_WORKER_URL`。`OSS_INTERNAL=true` 时，签给定位服务的地址使用 OSS 内网域名，所以 `VPS_OSS_HOSTS` 要包含内网主机名。浏览器上传和点云预览仍使用公网域名。

- **OSS** 按 `vps/{组织 ID}/{地图 ID}/{版本 ID}/` 存储 `source.zip`、`index.bin`、`points.json`。稠密版本的 `points.json` 记录格式和预览点数，`points.ply` 存储二进制 XYZ 和 RGB。使用开启阻止公共访问的私有桶。为 Web RAM 授予对该桶的 `oss:GetBucketAcl` 和对桶内 `vps/*` 的 `oss:GetObject`、`oss:PutObject`。创建桶和配置 CORS 的管理员还需要相应的建桶与 CORS 权限。[阿里云建桶权限](https://help.aliyun.com/zh/oss/developer-reference/putbucket) · [CORS 权限及规则](https://help.aliyun.com/zh/oss/developer-reference/putbucketcors)
- **浏览器** 拿到团队写权限后申请 30 分钟有效的签名 PUT，按签名给定的 `Content-Type` 和 `x-oss-forbid-overwrite` 直接上传 ZIP。新桶的 CORS 允许实际编辑器 Origin 的 GET、PUT、HEAD，允许这两个请求头。源对象的长度也参与签名，由浏览器从上传文件设置。导入请求在索引和点云均写入后将版本标为就绪；处理响应中断可对同一版本重试。具有编辑权限的用户通过 5 分钟签名 GET 加载点云。
- **PostgreSQL** 的 `vps_map_version` 保存团队、地图、修订号、对象前缀、尺度与坐标轴、点数和就绪时间。Scene 通过复合外键绑定同一团队的版本，选择地图与演出内容共用场景乐观锁。同团队复制沿用地图版本；跨团队复制生成未绑定的演出副本，可选择目标团队的地图。
- **定位服务** 在本地磁盘缓存指定版本的紧凑索引，可同时打开多张地图。收到灰度帧后返回相机在该地图中的姿态。缓存淘汰后，下次查询只从私有 OSS 取回索引，不再下载源包。扫码端仅获得演出资源、版本 ID、标定和本次位姿。

## 用 CLI 导入和绑定

网页编辑器里的操作也可以用 [Web CLI](scene-agent.md) 完成，适合重复导入或脚本化搭建。完整命令见 CLI 仓库 `docs/usage.md` 的「VPS 地图」。

1. `POST /api/organizations/{团队}/vps-maps` 提交名称、ZIP 字节数和标定，得到地图版本 ID、签名上传地址和必须携带的请求头。
2. 用 PUT 把 ZIP 直接传到签名地址，再请求 `POST …/vps-maps/{版本}/complete`。263 MB 的办公室地图在线上导入用时 29 秒。
3. 保存场景后，用 `PATCH /api/scenes/{场景}` 提交 `expectedLockVersion` 和 `vpsMapVersionId` 完成绑定。

## 按实物摆放内容

绑定地图后，场景原点和三个轴就是标定时选的实物位置，单位是米，因此可以直接按实物坐标摆放。线上场景「办公室 · 纸飞机绕场」是一个完整例子：原点在会议桌面，Y 轴向上，大屏在 −Z 方向。

- **先量再摆。** 把稠密点云换算到场景坐标，从俯视图和立面图读取桌沿、书架、大屏和投影仪的位置。点云里墙面、书架和门的偏转角一致，可以用来检查读数。
- **用实拍照片检查。** 重建里每张照片都有相机位姿。把 `scenes render` 的相机设成同一位姿，将渲染图叠到照片上，描边和实物是否重合一眼可见。
- **比例取决于标定。** 办公室地图的米制比例是估算值，位置能对齐，标注的长度按约数写。
- **没有遮挡。** 播放器不识别真实物体，柜子和人后面的内容仍会画出来，主要内容放在观众能直接看到的地方。

## 扫码与验证

二维码继续使用组织 ID 和 Scene ID。新版小程序在 `POST /api/miniapp/scenes/preview` 发送 `supports_vps:true`。绑定地图的场景返回 `vps:{versionId,calibration}`。旧客户端请求此类场景收到 HTTP 426；普通场景仍可按观看位置放置。

`POST /api/miniapp/scenes/localize` 接收 `application/octet-stream` 的紧凑 gray8 帧。查询字段为 `organization_id,scene_id,version_id,frame_id,width,height,fx,fy,cx,cy`。已定位成功的手机附带 `refresh=1`，服务繁忙时先让给还没看到内容的人。Web 服务按已保存的活动场景查找地图，重验版本，核对工作进程的地图和帧回显。

HTTP 429 表示正在排队，503 表示地图正在载入或服务暂不可用，手机显示原因后自动重试。422 表示索引由旧版服务生成，需要创作者重新上传地图。工作进程的资源限额、排队规则和实测结果见 `ai-location/deploy/vps/README.md`。

相机使用拍摄时的 VisionKit 位姿对齐，短暂 VPS 失配时由本地 SLAM 维持。滑动、转身和退出后重新进场的米制偏差需要在实物标记处验收。

Web 回归包括 `npm run test:integration` 的 VPS 路由与数据库用例。编辑器浏览器用例为 `scripts/test-scene-vps-editor.mjs`。Python 工作进程可用一张已有的办公室地图验证冷缓存定位，具体命令见其 README。云端验收还需核实源包匿名读取被拒、编辑器签名点云可读，以及清空测试缓存后从真实 OSS 恢复并定位。
