# 线上部署与服务说明

[生产网站](https://www.spatialmemory.online/)和小程序 API 共用上海一台 **2 核 2 GiB** 轻量应用服务器。Caddy、Next.js、PostgreSQL 和模型缩略图工作进程常驻。pgAdmin 按需启动，SAGE 网关已退役。手机空间定位和 Google 登录中转不在这台服务器上，运行在[阿里云函数计算](#函数计算)的函数中，模型封面和从视频生成定位地图也由函数完成。

**2026-12-24 11:18（北京时间）巡检**。生产 Web 与缩略图进程均运行 [`ce3c6d81`](https://github.com/WangZhewei1027/spatial-memory/commit/ce3c6d810910195f42eec0f6bbda5217ca2772d3)，由本机发布。首页返回 200，两个应用容器健康、重启次数为 0。配套小程序 1.4.0 已上传微信，见[小程序发布](#小程序发布)。

| 需要做什么 | 查阅 |
| --- | --- |
| 发布 Web、读懂发布耗时、排查 OSS 传输或回退 | [Web 部署流程与原理](web-deployment.md) |
| 核对容器、端口和公网响应 | [服务与资源](#服务用途与部署方式) · [只读巡检](#只读巡检与文档维护) |
| 更新、回退或排查手机定位、模型封面渲染和 Google 登录函数 | [函数计算](#函数计算) |
| 升级或恢复生产库 | [迁移手册](content-model-migration-runbook.md) · [备份与恢复边界](#数据库迁移与备份) |
| 启停数据库管理页面或排查模型封面 | [pgAdmin](pgadmin.md) · [素材缩略图](../assets/asset-thumbnails.md) |

## 数据库与发布范围

12 月 21 日先在隔离副本演练，再单独执行以下 6 项生产迁移。迁移账本从 21 条增至 27 条，素材、资源、场景、投放及活动的数据指纹与迁移前一致。随后 Web 工作流执行了[只读部署检查](../../scripts/db/deployment-check.mjs)。

| 功能 | 12 月 21 日已应用的迁移，按执行顺序 |
| --- | --- |
| [场景 VPS 地图](../scenes/scene-vps.md) | `20261209000000_vps_map_versions.sql` |
| [林路](../workbench/forest.md) | `20261213000000_forest_activity.sql`、`20261215000000_forest_plane_offset.sql`、`20261215010000_forest_direct_planting.sql`、`20261216000000_forest_independent_trees.sql` |
| [模型异步缩略图](../assets/asset-thumbnails.md) | `20261221000000_model_thumbnail_jobs.sql` |

12 月 24 日单独应用了 `20261224000000_vps_map_builds.sql`（[定位地图页](../scenes/scene-vps.md)：从视频生成和直接上传建好的地图）。它只给 `vps_map_version` 加列和放宽源文件大小，先在当天备份的副本上演练，账本增至 28 条，19 个场景的内容指纹不变。

12 月 29 日备份并在独立副本演练后，执行 `20261229000000_vps_large_videos.sql` 扩展视频字节数及分片上传信息。迁移账本增至 29 条，5 张地图原字段和 21 个场景文档的内容指纹与最新备份相同。

VPS 地图桶的 ACL 为私有，抽查对象匿名读取返回 403。12 月 23 日起生产已启用 VPS：ZIP 导入由同机容器 `spatial-memory-vps-vps-1` 处理，手机定位和视频建图由函数计算处理，见下方组件表和[配置说明](../scenes/scene-vps.md#存储与服务)。线上有「办公室 · 会议桌」地图和绑定它的场景「办公室 · 纸飞机绕场」。12 月 24 日这张地图换成新建图流程的结果（864 张图、63,664 个定位点），旧地图已删除；换图前后各用 48 张测试画面经线上接口定位，都是 46 张成功，同一张画面在场景里的位置相差中位数 0.8 厘米。手机现场效果尚未验收。

历史版本与验收见 [Web 发布历史](../history/web-releases.md)。2026-11-01 的生产身份切换与恢复材料见[迁移记录](../history/spatial-memory-migration.md)。

## 部署关系图

下图包含网站、数据库、存储桶和函数。实线表示业务请求或后台任务，虚线表示定时备份。发布时本机和服务器还会临时使用私有桶的 `ops/deploy/` 前缀，详见[发布时序图](web-deployment.md#从提交到上线)。

```mermaid
flowchart TB
    client["浏览器与微信小程序"] -->|HTTPS| caddy
    admin["运维人员"] -->|db 子域名| caddy
    subgraph host["上海轻量应用服务器"]
        caddy["Caddy"] -->|网站和 API| app["Next.js"]
        caddy -->|按需开放| pgadmin["pgAdmin"]
        app -->|读写业务数据| db[("PostgreSQL + PostGIS")]
        pgadmin --> db
        worker["模型缩略图进程"] -->|领取任务| db
        db -.->|pg_dump| backup["每天 03:30 备份"]
        app -->|导入 ZIP 地图| importer["VPS 地图导入"]
    end
    subgraph fc["阿里云函数计算"]
        locate["上海 · 手机定位"]
        build["上海 · 视频建图"]
        cover["上海 · 模型封面渲染"]
        relay["香港 · Google 登录中转"]
    end
    app -->|内网，相机画面| locate
    app -->|内网，启动建图任务| build
    app -->|换取令牌和公钥| relay
    worker -->|内网，发模型收图片| cover
    relay --> google["Google"]
    importer -->|读源包，写索引和点云| maps[("上海 OSS 地图桶")]
    locate -->|内网读索引| maps
    build -->|内网读视频，写进度、索引和点云| maps
    app -->|读建图进度，核对上传的地图文件| maps
    client -->|编辑者直传视频或地图文件| maps
    client -->|读取媒体| media[("上海 OSS 素材桶")]
    app -->|上传| media
    worker -->|读模型、写封面| media
    backup -.->|写入 db/| private[("上海 OSS 私有桶")]
```

Next.js 直接调用微信开放接口和阿里云号码认证服务。函数只由 Next.js 或缩略图进程调用，都没有数据库访问权限。

## 服务用途与部署方式

主机地域为 `cn-shanghai`，部署目录为 `/opt/spatial-memory`。Compose 项目名为 `spatial-memory`，网络为 `spatial-memory_default`。阿里云记录的到期时间为 2027-02-20 00:00（北京时间）。

### 资源分配

下表为 12 月 23 日 20:53 的一次采样，刚完成发布和两次封面测试。系统可见内存为 1,613 MiB，可用约 747 MiB。交换空间共 2,047 MiB，已用 31 MiB。系统盘 40 GiB，使用率 71%，可用约 12 GiB。应用与数据库共用主机，部署解包、视频转码和数据库查询都会争用资源。

| Compose 服务 | CPU 与内存配置 | 当时内存用量 |
| --- | --- | ---: |
| `app` | 与主机共享，未单设 CPU 或内存上限 | 112.8 MiB |
| `model-thumbnail` | 最多 1 核，内存上限 640 MiB，内存与交换空间合计上限 768 MiB | 111.6 MiB |
| `db` | 与主机共享，`shared_buffers=256MB`，最多 50 个连接 | 116.2 MiB |
| `caddy` | 与主机共享，未单设 CPU 或内存上限 | 43.3 MiB |
| `pgadmin` | 启动后最多 1 核、512 MiB | 已停止 |
| VPS 地图导入（独立 Compose 项目） | 最多 1 核、512 MiB | 49.1 MiB |

以上限额来自 [Compose 配置](../../deploy/docker-compose.yml)。容器按实际负载消耗资源，PostgreSQL 的共享缓冲区只占其总内存的一部分。封面改由函数渲染后，缩略图进程不再启动 Chromium。640 MiB 上限为回退到容器内渲染保留。

### 服务清单

| 服务 | 用途 | 部署方式与位置 | 核对时状态 |
| --- | --- | --- | --- |
| Caddy | HTTPS、域名跳转、反向代理、证书自动续期 | Compose 的 `caddy`，容器 `spatial-memory-caddy-1`，镜像 `caddy:2-alpine`。挂载 `/opt/spatial-memory/Caddyfile`，证书保存在 `spatial-memory_caddy-data` 卷 | 运行中。域名和原 IP 的 HTTPS 首页均返回 200，跳转保留查询参数 |
| Next.js | Web 页面、管理 API、小程序 API、Better Auth 登录鉴权、上传、识别候选与内容接口 | Compose 的 `app`，容器 `spatial-memory-app-1`，镜像 `spatial-memory:latest`，Node.js 22 + Next standalone，`linux/amd64` | `healthy`。匿名会话接口返回 200 和 `null`，用测试 UUID 查询小程序团队返回 200 和空数组。镜像内有 FFmpeg 和 ffprobe |
| PostgreSQL + PostGIS | 账号会话、团队、地图合集、素材、Scene、投放和空间查询 | Compose 的 `db`，容器 `spatial-memory-db-1`，镜像 `postgis/postgis:17-3.5`。数据库 `spatial_memory`，数据卷 `spatial-memory_db-data` | `healthy`。只读 SQL 确认 PostgreSQL 17.5、PostGIS 3.5.2，数据库处于主库模式，主机端口只绑定回环地址 |
| 模型缩略图 | 保存模型后异步生成 PNG | `model-thumbnail` 与 `app` 运行同一镜像，单并发，数据库连接池上限 3，无公网端口 | `healthy`，心跳正常。两个应用容器重启次数均为 0 |
| 手机网页版 | 8th Wall 版的静态文件 | Caddy 的站点 `m.spatialmemory.online`，文件在 `/opt/spatial-memory/mobile-web/current`，`/api/` 转发给 `app`。由手机网页版仓库的 `npm run deploy` 发布 | 2026-12-25 首次发布，证书由 Let's Encrypt 签发，首页和 `/api/` 转发返回 200。手机上的 AR 未实测 |
| pgAdmin 4 | 数据库管理 | Compose 的 `admin` 配置组，保留 `spatial-memory_pgadmin-data` 卷和私有凭据 | 默认关闭，管理域名返回 503，见 [按需启停](pgadmin.md) |
| SAGE 网关 | 已退役的图片特征网关 | 主机 `sage-fallback.service` | 进程已停止并禁用自启 |
| SAGE 推理 | 保留已停止的模型服务 | 阿里云上海 PAI-EAS | 5 个服务均为 `Stopped`，运行实例合计 0 |
| OSS 素材桶 | 保存媒体、3D 模型、二维码和部分静态资源 | 上海桶 `spatial-memory-media`。应用经 OSS SDK 上传，客户端经公开 HTTPS 地址读取 | `public-read`。抽查缓存图片，HEAD 和跨域预检均为 200，Range 读取为 206 |
| 数据库备份任务 | 导出生产数据库并上传到主机外的存储 | 主机 cron 执行 `/opt/spatial-memory/backup.sh`。`/etc/cron.d/spatial-memory-backup` 配置每天 03:30，服务器时区 `Asia/Shanghai` | cron 运行中。定时备份和迁移前备份的核对结果见[数据库迁移与备份](#数据库迁移与备份) |
| OSS 私有桶 | 持久备份与临时发布中转分开存放 | `spatial-memory-backups/db/` 保存数据库 dump，`ops/deploy/` 暂存镜像分片 | 桶为 `private`。`db/` 采用 30 天过期规则，发布脚本单独清理自己的分片 |
| OSS 地图桶 | 保存空间定位地图的源包、定位索引和点云 | 上海独立私有桶，桶名见服务器 `.env` 的 `VPS_OSS_BUCKET`。网站的 RAM 用户只能读写其中的 `vps/*`，浏览器和定位服务使用限时签名地址 | `private`，匿名读取返回 403 |
| 微信开放接口 | 获取 access token、生成合集和 Scene 的小程序码 | Next.js 服务端调用微信 API。生成图片按 `release/trial/develop` 分开缓存在 OSS，access token 缓存在应用进程内 | 生产容器已配应用凭据，到微信的 TLS 握手成功。OSS 有 12 月 18 日的缓存记录，未刷新令牌或生成新码 |
| 阿里云号码认证服务 | 发送、校验手机号验证码 | Next.js 内的 `lib/auth/sms.ts` 调用 Dypnsapi。使用服务端 RAM 凭据，不额外部署短信进程 | 生产容器到 Dypnsapi 的 TLS 握手成功。账号的短信认证统计查询成功，12 月 14–20 日未返回明细。未发短信或验证收码 |
| VPS 地图导入 | 校验上传的地图并生成定位索引，也是定位的备用服务 | 独立 Compose 项目 `/opt/spatial-memory-vps`，加入 Web 的内部网络，限 1 核、512 MiB，不开放端口。源码在 `spatial-memory-vps/deploy/vps` | 12 月 23 日导入办公室地图（263 MB、900 张图）成功，用时 29 秒 |
| VPS 视频建图 | 把上传的现场视频建成定位地图 | FC 3.0 上海函数 `spatial-memory-vps-build`，16 vCPU、32 GiB，每个实例一次建一张，最多 4 个实例，单次最长 12 小时。由 `spatial-memory-mapping/deploy/vps-build/deploy.sh` 发布 | 公网入口已关闭。12 月 24 日网站新版上线后经内网调用成功，见[视频建图](#视频建图) |
| VPS 手机定位 | 计算手机在地图中的位置 | FC 3.0 上海函数 `spatial-memory-vps`，2 vCPU、2 GiB、2 个计算线程，10 GiB 临时磁盘和 3 GB 索引缓存，每个实例一次算一帧，最多 30 个实例。由 `spatial-memory-vps/deploy/vps/fc/deploy.sh` 发布 | 公网入口已关闭，请求返回 403。12 月 23 日换成 2 核后，从网站容器调用 160 / 160 帧成功，每帧中位数 0.31 秒。错误密钥返回 401 |
| 模型封面渲染 | 把模型画成 512 × 512 PNG | FC 3.0 上海函数 `spatial-memory-model-thumbnail`，2 vCPU、2 GiB，每个实例一次画一张，最多 3 个实例。由 [deploy/model-thumbnail/deploy.sh](../../deploy/model-thumbnail/deploy.sh) 发布 | 12 月 23 日 20:39 网站切换到函数。在生产上传测试模型，9–13 秒后出现封面，此前由服务器渲染时为 29–35 秒。12 个线上模型的渲染结果与原封面几乎逐像素一致。公网入口已关闭，错误密钥返回 401 |
| Google 认证中转 | Google 令牌交换、刷新与签名公钥获取 | FC 3.0 中国香港 `cn-hongkong` 函数 `spatial-memory-google-oauth-relay`，Node.js 20、128 MiB、0.05 vCPU，按需运行，最多 2 个实例。由 [独立脚本](../../scripts/deploy-google-auth-relay.mjs) 发布，配置见 [中转说明](google-auth-relay.md) | 12 月 23 日复查函数、HTTP 触发器和实例上限。上海应用容器请求 `/jwks`，无密钥返回 401，带密钥返回 200 和两把 RSA 公钥。未执行真实账号授权 |
| 微信小程序 | 扫码入口、地图内容与 Scene 播放、手机端 AR | 兄弟项目 `spatial-memory-mini-program` 通过微信开发者工具独立编译、上传和发布。通过 `/api/miniapp/*` 访问 Web 后端 | 1.4.0 已于 12 月 23 日上传，需在微信后台设为体验版、提交审核并发布。真机 AR 未验收 |
| Web 发布 | 检查、构建、传输和切换 Web 版本 | GitHub 运行检查，开发者电脑运行 [`npm run deploy`](../../scripts/deploy.sh) 构建，经私有 OSS 中转镜像差异，由云助手切换。[GitHub 发布](../../.github/workflows/deploy.yml)保留为手动备用 | 12 月 23 日 20:52 首次本机发布成功，从推送到上线约 5 分半，见[耗时分析](web-deployment.md#如何解读发布耗时) |

SMTP 邮件发送是可选功能，核对时未配置 `SMTP_HOST` / `SMTP_FROM`。Better Auth 运行在 Next.js 内，没有单独的认证容器。当前主链路不通过 Vercel 或 Supabase。历史迁移记录不代表仍在使用那些服务。

## 域名、端口与请求路径

`www.spatialmemory.online` 和 `spatialmemory.online` 的 DNS A 记录都指向 `139.196.189.102`。实测 `www` 的 HTTP 请求返回 308 转到 HTTPS，裸域名的 HTTPS 请求返回 301 转到 `www`，均保留查询参数。原 IP 的 HTTPS 入口仍可用，供客户端域名切换过渡使用。

`db.spatialmemory.online` 同样指向此主机，由 Caddy 独立路由到 pgAdmin，不经过网站的登录系统。

| 入口 | 可达范围 | 作用 |
| --- | --- | --- |
| TCP 80、TCP/UDP 443 | 公网 → Caddy | HTTP 跳转、HTTPS / HTTP/3 |
| TCP 22 | 运维与备用 GitHub 发布 → 主机 SSH | 备用部署、只读检查、数据库隧道 |
| `app:3000` | Docker 内部网络 | Caddy 转发到 Next.js。未映射为主机公网端口 |
| `pgadmin:80` | Docker 内部网络 | Caddy 转发到数据库管理页面。未映射主机端口 |
| `db:5432` / `127.0.0.1:5432` | Docker 内部网络和主机回环 | Web、缩略图进程和按需启动的 pgAdmin 使用内部网络。外部运维通过 SSH 隧道进入 |
| `/_sage/*` | 经 Caddy 的 HTTPS 入口 | 已退役，直接返回 HTTP 410 |
| `spatialmory-vps-xrmyaqatrf.cn-shanghai-vpc.fcapp.run` | 仅阿里云上海内网，函数校验独立密钥 | 手机定位。地址和密钥只在服务端配置 |
| `spatialhumbnail-ntivtrxehz.cn-shanghai-vpc.fcapp.run` | 仅阿里云上海内网，函数校验独立密钥 | 模型封面渲染。地址和密钥只在服务端配置 |
| `spatialps-build-ruetubqvjx.cn-shanghai-vpc.fcapp.run` | 仅阿里云上海内网，函数校验独立密钥 | 视频建图。地址和密钥只在服务端配置 |
| `spatialth-relay-vsuiocyxbq.cn-hongkong.fcapp.run` | 公网 HTTPS 入口，函数校验独立调用密钥 | 香港 Google 中转，仅支持 `POST /token` 和 `GET /jwks`。调用密钥只在服务端配置 |

### 典型请求路径

- 管理与扫码请求经 Caddy 转给 Next.js，后者读写 PostgreSQL。素材和 Scene 保存即生效，引用通过 ID 读取当前内容。
- 上传模型时，Web 校验文件并写入或复用 OSS 对象，返回主回执。保存素材时写入 PostgreSQL 任务，独立进程稍后读取主文件、生成 PNG 并登记封面。进程把模型字节发给渲染函数并收回 PNG，自己不启动 Chromium。未配置函数时改为在容器内渲染。上传请求无需等待渲染。
- 图片由 sharp 压缩，音视频由 FFmpeg 转码。视频仍在上传时截帧。浏览器和小程序从素材桶读取最终文件，部分网页图片经 Next.js 图片优化接口。
- 小程序向 Next.js 请求附近的参考图，手机端完成比对，再请求关联投放。这个流程的相机图片留在手机端。
- 进入绑定了地图的场景时，小程序把灰度相机画面和镜头参数发给 Next.js。Next.js 核对场景和地图版本后，经内网转给上海定位函数。函数从地图桶读取索引，返回手机在地图中的位置和朝向，不保存画面。
- 在「定位地图」页添加地图时，浏览器把视频或建好的两个地图文件直接传到地图桶，不经过 Caddy。视频交给建图函数，它把进度、定位索引和点云写回地图桶，Next.js 读取进度；建好的地图文件由 Next.js 分段读取核对后直接启用。
- 用 CLI 导入 COLMAP ZIP 时，Next.js 让同机的导入容器校验源包，写回定位索引和编辑器点云。
- Google 登录时，浏览器将授权码带回网站 `/api/auth/callback/google`。上海 Next.js 经香港函数获取令牌和公钥，验签后在 PostgreSQL 中创建或关联账号、保存会话。

### 上传大小与超时

[上传策略](../../lib/upload/policy.ts)限制模型原文件最大 5 MiB，图片、匹配图和音频各 32 MiB，视频最大 512 MiB 且不超过 5 分钟。视频按 512 kbps 视频和 32 kbps 音频转码，其他文件存储上限为 5 MiB，匹配图另有 [4 MiB 上限](../../lib/anchor-matching.ts)。空间定位地图的视频最大 20 GB，定位索引最大 1.5 GB，点云最多 400 万点，CLI 导入的 ZIP 最大 1 GiB，都由浏览器或 CLI 直传 OSS，不受下面的 Caddy 限制。

主、备用 Caddy 配置仅对 `/api/upload` 放宽至 540 MB（十进制），其他请求上限为 35 MB。应用限制 multipart 请求为 513 MiB，上传端点绕过 Next proxy 的请求体复制并流式落盘。路由继续校验会话和团队权限。

生产启动时预加载 [standalone-http.cjs](../../scripts/standalone-http.cjs)，Node 接收请求的时限为 15 分钟，请求头时限为 60 秒。视频编码最多 300 秒。修改上传限制时同步核对镜像和 Caddy 配置。

## SAGE 网关退役

小程序已在设备端执行匹配，Web 不再调用 SAGE。场景 VPS 使用独立服务。已检查调用记录和 EAS 实例，执行 `systemctl disable --now sage-fallback.service`。Caddy 不再代理旧路径，主机网桥的 18080 端口应无监听。保留主机部署文件、私有配置和停止的 EAS 服务定义供恢复。旧版调度机制见兄弟项目 `ai-location/deploy/sage/fallback/README.md`。不要调用可启动 GPU 的旧健康检查或推理接口。

## Web 发布方式

推送 `main` 只触发 GitHub 检查。上线需在 Web 仓库运行 `npm run deploy`，它在本机构建 Linux 镜像，并只读核对生产库。服务器复用已有的 OCI 数据块，通过私有 OSS 补齐缺失部分，校验完整镜像后更新 `app` 和 `model-thumbnail`。发布保留主机 `.env`，数据库升级、小程序、VPS 地图导入容器和各个函数各自独立发布。

[Web 部署流程与原理](web-deployment.md)说明触发方式、构建缓存、传输校验、失败回退与备用的 GitHub 发布。配置入口为 [Dockerfile](../../Dockerfile)、[Compose](../../deploy/docker-compose.yml)、[Caddyfile](../../deploy/Caddyfile) 和[环境变量示例](../../deploy/env.example)。

### 小程序发布

小程序不随 Web 自动发布。Web 接口有配套改动时，先等 Web 发布成功，再处理小程序。命令行上传、版本号和微信后台步骤见兄弟仓库 `spatial-memory-mini-program/docs/local-development.md` 的「上传体验版／正式版」。

| 版本 | 上传日期 | 内容 | 依赖的 Web |
| --- | --- | --- | --- |
| 1.4.0 | 2026-12-23 | 场景空间定位、林路、与编辑器一致的场景光照 | `59b9eb5d` 或更新 |

不带空间定位的旧版本打开绑定了地图的场景时，接口返回 426，手机提示更新小程序。其他场景照常播放。

### 错误日志的版本与堆栈还原

镜像构建参数 `APP_RELEASE` 为完整提交号，写入每条 `error_log` 的 `context.release`。未提供时本地构建读取 Git，Docker 构建记为 `dev`。生产构建生成不带 `sourceMappingURL` 的客户端 source map，`scripts/extract-client-sourcemaps.mjs` 将其从公开的 `.next/static` 移到 `.next/client-sourcemaps`，镜像单独复制该目录。`/api/errors` 只用当前版本的 map 把浏览器堆栈还原到 `context.stack_original`。旧版本页面上报的堆栈保持原样。

### 服务端素材缩略图

封面默认由[渲染函数](#模型封面渲染)生成。生产镜像仍包含 FFmpeg、配套的 Chromium headless shell、本地渲染器和 Draco、Meshopt 解码器，供回退使用。构建时用样例 GLB 验证 Linux 软件 WebGL 能生成 512 × 512 PNG。运行时健康检查读取工作进程心跳，实际生成结果需核对任务记录和素材封面。

任务保存在 `model_thumbnail_job`。可领取的任务每次处理一个，失败最多尝试 3 次，已保存的原模型仍可用。2026-11-04 的历史补图已完成 137 个模型和 5 个视频，6 条异常源文件未自动入队。失败查询和定向补图见[素材缩略图说明](../assets/asset-thumbnails.md)。

### OSS 媒体跨域与浏览器缓存（2026-10-29）

当日复核素材桶 `spatial-memory-media` 的 CORS 规则，来源为 `*`，方法为 `GET` / `HEAD`，允许请求头 `*`，暴露 `ETag` / `Content-Length`，预检缓存 86400 秒，已开启 `ResponseVary=true`。实测无 Origin、本地 Origin 和线上 Origin 三种请求均返回 `Vary: Origin`，后两者还返回 `Access-Control-Allow-Origin: *`。此规则只允许跨域读取，不允许浏览器跨域上传或删除。

2026-10-29 在 Chrome 复现了原音频 URL 加载失败，而同一文件使用新缓存键可以播放。仅重新获取该音频的缓存后，原 URL 也恢复。音频文件和编码没有修改。修改 CORS 配置不会自动失效浏览器已经缓存的旧响应。遇到旧页面仍报缺少 `Access-Control-Allow-Origin`，先保存未保存的场景，再重新加载。必要时在开发者工具禁用缓存后刷新一次。不要通过移除视频的 `crossOrigin` 来处理，WebGL 视频纹理仍需要 CORS。

排查时分别发送不带 Origin、带 `Origin: http://localhost:3000` 和带线上 Origin 的请求。三者均应有 `Vary: Origin`，后两者应有匹配的 `Access-Control-Allow-Origin`。同时检查 `Range` 请求返回 206 及其预检是否成功。预检缓存时间与对象的一年 `Cache-Control` 是两个独立设置。无需为了修复 CORS 禁用素材的长期缓存。配置说明见 [OSS CORS](https://help.aliyun.com/zh/oss/user-guide/configure-cross-origin-resource-sharing) 和 [PutBucketCors / ResponseVary](https://help.aliyun.com/zh/oss/developer-reference/putbucketcors)。

### 登录配置与 Google 网络依赖

新用户通过 Google 或中国大陆手机号注册，存量邮箱保留密码登录。密码重置仅支持手机号验证码。此改动不需要数据库迁移，认证回归由 `scripts/test-sms-auth.cjs` 纳入 CI。

Google 的 `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` 保存于服务器 `/opt/spatial-memory/.env`，回调地址为 `https://www.spatialmemory.online/api/auth/callback/google`。生产凭据已于 2026-10-19 配置，重建应用容器后生效。凭据不进入仓库或镜像。

上海主机无法直连 Google，因此服务端请求通过中国香港 FC 中转。`GOOGLE_RELAY_URL` 和 `GOOGLE_RELAY_SECRET` 保存在 `/opt/spatial-memory/.env`，网站仍负责 OAuth state、PKCE、Google JWT 验签、账号关联与会话。香港函数没有数据库访问权限。用户浏览器仍须能打开 Google 授权页。真实账号授权与自动化测试的验证范围见 [中转说明](google-auth-relay.md)。

## 函数计算

四个函数都使用函数计算 3.0，按用量计费，没有常驻实例，由网站后端携带独立密钥调用。发布 Web 不会更新它们。下表核对于 2026-12-23（北京时间），手机定位和视频建图两列的资源规格于 12 月 29 日复核。

| | 手机定位 | 视频建图 | 模型封面渲染 | Google 登录中转 |
| --- | --- | --- | --- | --- |
| 函数 | `spatial-memory-vps` | `spatial-memory-vps-build` | `spatial-memory-model-thumbnail` | `spatial-memory-google-oauth-relay` |
| 地域 | 上海 `cn-shanghai` | 上海 `cn-shanghai` | 上海 `cn-shanghai` | 中国香港 `cn-hongkong` |
| 运行环境 | `custom.debian12`，代码包自带 Python 3.13 | `custom.debian12`，代码包自带 Python 3.13、FFmpeg 和 OpenMVS | `custom.debian12`，代码包自带 Node.js 22 和 Chromium | Node.js 20 |
| 单实例规格 | 2 vCPU、2 GiB、2 个计算线程，一次处理一帧 | 16 vCPU、32 GiB，专用内网 NAS，单任务预估工作空间上限 300 GB，一次建一张地图 | 2 vCPU、2 GiB，一次画一张 | 0.05 vCPU、128 MiB |
| 超时与实例上限 | 30 秒，30 个 | 12 小时，4 个，异步任务不自动重试 | 120 秒，3 个 | 15 秒，2 个 |
| HTTP 触发器 | `http`，公网入口已关闭，只接受上海内网请求 | `http`，公网入口已关闭，只接受上海内网请求 | `http`，公网入口已关闭，只接受上海内网请求 | `authenticated-http`，公网 HTTPS |
| 网站 `.env` 配置 | `VPS_LOCALIZE_URL`、`VPS_LOCALIZE_TOKEN` | `VPS_BUILD_URL`、`VPS_BUILD_TOKEN` | `MODEL_THUMBNAIL_URL`、`MODEL_THUMBNAIL_TOKEN` | `GOOGLE_RELAY_URL`、`GOOGLE_RELAY_SECRET` |
| 函数中对应的密钥 | `VPS_WORKER_TOKEN`，值与 `VPS_LOCALIZE_TOKEN` 相同 | `VPS_BUILD_TOKEN` | `MODEL_THUMBNAIL_TOKEN` | `GOOGLE_RELAY_SECRET`，另存 Google client ID 和 secret |
| 源码 | 兄弟项目 `spatial-memory-vps/deploy/vps`，发布文件在 `fc/` | 兄弟项目 `spatial-memory-mapping/mapping`，发布文件在 `deploy/vps-build/` | [deploy/model-thumbnail](../../deploy/model-thumbnail/server.ts) | [deploy/google-auth-relay](../../deploy/google-auth-relay/index.mjs) |
| 故障影响 | 绑定地图的场景无法定位，其他场景照常 | 上传的视频生成不了地图，本机建好的地图照常上传，已有地图照常使用 | 新模型暂时没有封面，模型本身照常使用 | Google 登录失败，手机号和存量邮箱登录照常 |

四个触发器的 `authType` 都是 `anonymous`，由函数代码校验密钥。更换密钥时要同时更新函数和网站 `.env`，再重建应用容器。函数都没有接入日志服务，排查时先看应用容器和缩略图容器的日志，再看函数计算控制台的监控指标。

### 更新与回退手机定位

在 `spatial-memory-vps` 仓库运行以下命令，只更新代码并保留现有设置。首次创建和密钥用法见 `spatial-memory-vps/deploy/vps/README.md`。

```bash
VPS_BUCKET=<地图桶> CODE_BUCKET=spatial-memory-backups bash deploy/vps/fc/deploy.sh
```

导入容器和定位函数运行同一份代码。修改定位算法或索引格式后，两边都要更新，否则可能无法读取对方生成的索引。

函数出问题时，可以让导入容器接管定位。备份 `/opt/spatial-memory/.env`，删除 `VPS_LOCALIZE_URL` 和 `VPS_LOCALIZE_TOKEN` 两行，再在 `/opt/spatial-memory` 运行 `docker compose up -d --wait app`。这是手动切换，会短暂重启网站。已从网站容器直接调用导入容器定位成功，整套切换步骤尚未演练。

| 实测（2026-12-23，不含手机网络） | 定位函数 | 导入容器接管时 |
| --- | ---: | ---: |
| 闲置约 5 分半、实例回收后的首次定位 | 3.3–4.6 秒 | 约 3.4 秒，含首次下载索引 |
| 之后每帧 | 约 0.3 秒（2 核），此前 1 核约 0.55–0.7 秒 | 约 1.2 秒 |
| 30 部手机同时进入 8 张地图，首次定位中位数 / 最慢 | 2.3 / 3.3 秒 | 29 / 51 秒 |

除“之后每帧”外，表中函数数据测于 1 核 1 GiB，尚未在 2 核下重测。换成 2 核后，每帧计算时间中位数从 0.52 秒降到 0.33 秒，每帧费用约增加三成。30 个实例全部占满时，目录价约每小时 27 元。对比方法和数据见 `spatial-memory-vps/deploy/vps/README.md` 的「函数计算」。

退回 1 核时，把函数改为 1 vCPU、1024 MB，并将环境变量 `VPS_LOCALIZE_THREADS` 改为 1，保留其他环境变量。代码和网站都不用重新发布。

实例达到上限时，函数计算返回 429，手机显示排队并自动重试。调低上限后，已有实例回收前仍会处理请求。

### 视频建图

建图函数在专用 VPC 的 NAS 挂载点 `/mnt/vps-build` 隔离每个任务的原片和工作文件，结束后清理。视频上传签名有效期 12 小时，建图读写签名有效期 18 小时。函数只通过限时签名地址读写地图桶，不持有数据库或 OSS 凭据，也不回调网站。用户传完视频后，网站向函数的内网地址发一次 `POST /build`，带 `X-Fc-Invocation-Type: Async`，函数计算立即应答，任务在后台运行。之后网站从地图桶读 `status.json` 显示进度。视频的时长上限、工作空间和实测结果见 `spatial-memory-mapping/deploy/vps-build/README.md`。

在 `spatial-memory-mapping` 仓库运行以下命令，只更新代码并保留现有设置。需要 Docker，并且 `spatial-memory-vps` 仓库要在它旁边：打包时取那里的 `deploy/vps/map_index.py`。首次创建另需 `VPS_BUILD_TOKEN_FILE`，指向至少 32 个字符的私有密钥文件。更新前先确认「定位地图」页没有正在生成的地图。

```bash
VPS_BUCKET=<地图桶> CODE_BUCKET=<同地域的私有桶> bash deploy/vps-build/deploy.sh
```

函数出问题时网站不用改：视频的生成任务会失败并在页面显示原因，用户可以改用本机建图脚本，在同一页上传建好的两个地图文件，这条路不经过函数。删除 `/opt/spatial-memory/.env` 里的 `VPS_BUILD_URL` 和 `VPS_BUILD_TOKEN` 并重建应用容器后，启动生成会直接返回 503。

2026-12-24 网站新版上线后在生产验证：上传办公室的 360 视频（37.5 秒，282 MB），网站启动任务，函数 20 分 38 秒建成地图，864 张图、63,245 个定位点，自测 83 / 91 张能定位，与本机建图的结果一致。当天第一次启动落在一台挂不上内存工作空间的实例上，任务在开始前被拒绝，重新打包函数代码后解决。

### 模型封面渲染

函数只接收模型字节、返回 PNG，不持有数据库或 OSS 凭据。领取任务、读取模型、写回封面和重试仍由服务器上的 `model-thumbnail` 进程负责，见[素材缩略图](../assets/asset-thumbnails.md)。

在 Web 仓库运行以下命令，只更新代码并保留现有设置。需要 Docker 和已安装的 `node_modules`。首次创建另需 `MODEL_THUMBNAIL_TOKEN_FILE`，指向至少 32 个字符的私有密钥文件。

```bash
CODE_BUCKET=spatial-memory-backups bash deploy/model-thumbnail/deploy.sh
```

修改渲染器、升级 `three` 或 `playwright-core` 后，要重新发布函数，发布 Web 不会更新它。

网站通过 `/opt/spatial-memory/.env` 中的 `MODEL_THUMBNAIL_URL` 和 `MODEL_THUMBNAIL_TOKEN` 调用函数。函数出问题时，备份 `.env`，删除这两行，再在 `/opt/spatial-memory` 运行 `docker compose up -d --wait model-thumbnail`，封面恢复由服务器容器渲染，网站不重启。两项只填一项时任务会失败，不会退回本机渲染。这套回退步骤尚未在生产演练。

| 实测（2026-12-23，生产） | 函数渲染 | 服务器渲染 |
| --- | ---: | ---: |
| 上传到出现封面，极小模型 / 1.9 MB 模型 | 11.2 / 11.0 秒，复测 12.9 / 9.3 秒 | 29.2 / 34.6 秒 |
| `model-thumbnail` 容器内存峰值 | 111 MiB | 581 MiB |

渲染失败的原因由函数随响应返回，记录在 `model-thumbnail` 容器日志中，附带函数计算的请求 ID。Chromium 必须带 `--disable-gpu-sandbox` 启动。12 月 23 日实测，不带此参数时 100 个新实例中有 74 个无法创建 WebGL，加上后 75 个新实例全部成功。

### 更新 Google 登录中转

用 [deploy-google-auth-relay.mjs](../../scripts/deploy-google-auth-relay.mjs) 发布，私有配置文件的字段、测试命令和故障处理见[中转说明](google-auth-relay.md)。上海服务器无法直连 Google，去掉 `GOOGLE_RELAY_URL` 不能恢复 Google 登录。需要回退时，从 Git 历史重新发布上一版函数代码。

香港地域还保留改名前的 `sanlin-google-oauth-relay`，已禁止调用，仅供恢复旧版本，来历见[迁移记录](../history/spatial-memory-migration.md)。两个名称相近，清理时不要误删 `spatial-memory-google-oauth-relay`。

## 数据库迁移与备份

生产数据库已在 2026-10-19 完成团队内容模型迁移。部署脚本不会自动改表。后续迁移按以下顺序执行。

1. 获取目标库完整备份，在隔离副本验证迁移及数据保留。需要破坏性升级时安排停写，并在停写后获取最新备份。
2. 经 [`scripts/db-tunnel.sh`](../../scripts/db-tunnel.sh) 连接目标库，按 [迁移手册](content-model-migration-runbook.md) 执行 `npm run db:migrate`，核对迁移账本、引用和归档。
3. 运行只读部署检查，再发布匹配结构的 Web。涉及客户端协议变化时协调小程序独立发布和验收。

[`deploy/backup.sh`](../../deploy/backup.sh) 使用 PostgreSQL custom 格式压缩导出，保存为 `/opt/spatial-memory/backups/spatial-memory-<时间>.dump`，随后上传到私有 OSS 的 `db/` 前缀。本地通过 `find -mtime +3` 清理旧 dump。已通过 OSS API 核对 `expire-backups` 规则，`db/` 前缀下的对象在 30 天后过期。

12 月 21 日有两个用途不同的恢复点。

| 时间（北京时间） | 备份与核验 |
| --- | --- |
| 03:30 定时备份 | `spatial-memory-20261221-033001.dump` 大小为 5,413,828 字节，主机与 OSS 的大小和校验值相符，`pg_restore -l` 可读取目录。11 月 22 日至 12 月 21 日每天均有定时备份 |
| 15:15 迁移前备份 | `spatial-memory-20261221-151536.dump` 已核对 SHA-256，并在隔离的 PostgreSQL 17 + PostGIS 实例恢复、演练迁移和复查数据。授权工作站上的恢复记录位于工作区根目录 `.local-db-backups/model-queue-20261221-151536/` |

12 月 24 日应用 `20261224000000_vps_map_builds.sql` 前的备份是 `spatial-memory-20261224-110122.dump`（5,457,540 字节）。主机、OSS 和本机副本的 SHA-256 相符，已在隔离的 PostgreSQL 17 + PostGIS 实例恢复并演练迁移。恢复记录在工作区根目录 `.local-db-backups/vps-map-builds-20261224-110122/`。

临时发布对象使用同一私有桶的 `ops/deploy/` 前缀，按运行编号隔离。清理发布残留时只处理相应的运行目录，保留 `db/` 下的恢复点。

这些 dump 备份数据库内容，不包含 OSS 媒体文件、服务器配置或 SAGE 凭据。数据库文件与 Caddy 证书使用持久卷。替换应用容器不会清空它们。恢复时需匹配数据库结构与应用版本，删表删列之后不能只回滚旧应用镜像。详见迁移手册。

目前 Web 与数据库共用一台主机，没有自动接管的备用主机或数据库副本。OSS 备份用于恢复，不能替代高可用。

## 只读巡检与文档维护

### 阿里云 CLI

本次使用阿里云 CLI 3.7.1，通过[中国站 OAuth](https://help.aliyun.com/zh/cli/oauth-credentials) 登录，默认地域为 `cn-shanghai`。先确认当前配置对应项目账号，再执行以下只读查询。最后一条使用 `jq` 汇总本页对象，若 `IsTruncated` 为 `true`，需继续分页后比较。

```bash
aliyun sts GetCallerIdentity --cli-query 'IdentityType'
aliyun swas-open ListInstances --RegionId cn-shanghai --PublicIpAddresses '["139.196.189.102"]' \
  --cli-query 'Instances[].{Host:Status,Service:BusinessStatus,Expires:ExpiredTime}'
aliyun eas ListServices --region cn-shanghai --ServiceName sage \
  --cli-query 'Services[].{Name:ServiceName,Status:Status,Running:RunningInstance}'
aliyun fc GetConcurrencyConfig --region cn-hongkong --functionName spatial-memory-google-oauth-relay \
  --cli-query 'reservedConcurrency'
aliyun fc GetFunction --region cn-shanghai --functionName spatial-memory-vps \
  --cli-query '{Version:description,Cpu:cpu,Memory:memorySize,Timeout:timeout}'
aliyun fc GetConcurrencyConfig --region cn-shanghai --functionName spatial-memory-vps \
  --cli-query 'reservedConcurrency'
aliyun fc GetTrigger --region cn-shanghai --functionName spatial-memory-vps --triggerName http \
  --cli-query 'triggerConfig'
aliyun fc GetFunction --region cn-shanghai --functionName spatial-memory-model-thumbnail \
  --cli-query '{Version:description,Cpu:cpu,Memory:memorySize,Timeout:timeout}'
aliyun ossutil api list-objects-v2 --bucket spatial-memory-backups --prefix db/ \
  --region cn-shanghai --output-format json | \
  jq '{IsTruncated,latest: ([.Contents[] | select(.Key | endswith(".dump"))] | max_by(.LastModified) | {Key,LastModified,Size})}'
```

身份查询成功只证明凭据有效。各项服务仍需单独核验权限。本次 FC 列举触发器返回 `AccessDenied`，按已知名称查询 `authenticated-http` 成功，地址与实际访问的中转入口一致。定位函数的 `Version` 末尾是 `spatial-memory-vps` 的提交号（2026-12-25 拆分仓库前发布的版本是 `ai-location` 的提交号，原仓库里仍能查到），封面函数的是 Web 仓库的提交号。定位函数的 `triggerConfig` 应包含 `"disableURLInternet":true`。`GetFunction` 的完整输出含有密钥，查询时保留 `--cli-query`。不要将完整的函数配置或登录凭据复制进巡检记录。

### 主机和公网入口

本次通过轻量应用服务器云助手执行只读检查。已有 SSH 权限时也可使用以下命令，不会迁移数据库或唤醒 GPU。

```bash
ssh root@139.196.189.102 'cd /opt/spatial-memory && docker compose ps'
ssh root@139.196.189.102 'cd /opt/spatial-memory-vps && docker compose --env-file vps.env ps'
ssh root@139.196.189.102 'docker inspect -f "{{.Name}} {{.Image}} {{.RestartCount}}" spatial-memory-app-1 spatial-memory-model-thumbnail-1'
ssh root@139.196.189.102 'systemctl show sage-fallback --property=ActiveState,UnitFileState'
ssh root@139.196.189.102 'tail -n 10 /var/log/spatial-memory-backup.log'
curl --head https://www.spatialmemory.online/
curl --head https://db.spatialmemory.online/misc/ping
curl --head https://www.spatialmemory.online/_sage/readyz
curl --head https://spatialmory-vps-xrmyaqatrf.cn-shanghai.fcapp.run/health
```

pgAdmin 关闭时返回 503，旧网关路径返回 410，定位函数的公网地址返回 403。首页成功不覆盖短信、Google 登录、识别、空间定位或手机 AR 全链路。更新域名、端口、Compose、函数、备份策略或小程序发布状态时，同步更新相应条目与核对日期。

服务职责以本文和部署配置为准。数据库升级与恢复统一查阅 [迁移手册](content-model-migration-runbook.md)。上文运行状态仅代表文首标注的核对日期。
