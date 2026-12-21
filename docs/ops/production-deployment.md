# 线上部署与服务说明

**2026-12-21 13:35（北京时间）巡检**。正式入口 <https://www.spatialmemory.online/> 返回 200，上海主机、四个 Compose 容器和数据库查询正常。线上镜像为 `spatial-memory:3c614ec9…`，与 [12 月 3 日的 Deploy](https://github.com/WangZhewei1027/spatial-memory/actions/runs/47066002225) 和本次核对时的远端 `main` 一致。

地图合集、Scene、基础素材和活动共用上海的 Next.js 应用与 PostgreSQL。媒体与数据库备份分别存放在两个上海 OSS 桶中。Google 登录经香港函数中转。小程序的图像匹配在设备端完成，旧 SAGE 网关仍在运行，GPU 均已停止。

## 发布前需要处理的事项

**本地版本尚不能直接部署。** 在生产库上运行本地 `a8a857dd` 的[只读部署检查](../../scripts/db/deployment-check.mjs)，迁移账本缺少以下 5 项。检查在此处停止，后续结构校验尚未执行。现网继续运行原版本，本次未执行迁移或发布。

| 功能 | 生产库待应用的迁移，按执行顺序 |
| --- | --- |
| [场景 VPS 地图](../scenes/scene-vps.md) | `20261209000000_vps_map_versions.sql` |
| [林路](../workbench/forest.md) | `20261213000000_forest_activity.sql`、`20261215000000_forest_plane_offset.sql`、`20261215010000_forest_direct_planting.sql`、`20261216000000_forest_independent_trees.sql` |

VPS 地图桶的 ACL 为私有，抽查对象匿名读取返回 403。生产应用容器尚未配置 `VPS_OSS_BUCKET`、`VPS_WORKER_URL` 和 `VPS_WORKER_TOKEN`，未验证生产定位服务。发布前按[迁移手册](content-model-migration-runbook.md)在备份副本演练，核对私有工作进程和存储配置，完成生产迁移后重新运行部署检查。小程序需单独确认发布版本和真机结果。

历史版本与验收见 [Web 发布历史](../history/web-releases.md)。2026-11-01 的生产身份切换与恢复材料见[迁移记录](../history/spatial-memory-migration.md)。

## 部署关系图

实线表示业务访问，虚线表示部署或备份。

```mermaid
flowchart TB
    WEB["浏览器<br/>网站与管理后台"]
    MINI["微信小程序<br/>地图、Scene、AR 展示"]
    CI["GitHub Actions<br/>main 分支构建与部署"]
    FC_DEPLOY["函数独立部署脚本<br/>deploy-google-auth-relay.mjs"]

    subgraph SERVER["阿里云轻量应用服务器 · 上海 · 139.196.189.102"]
        CADDY["Caddy 容器 · HTTPS 入口<br/>www.spatialmemory.online<br/>证书自动续期"]
        APP["Next.js 容器 · 网站 + 后端 API<br/>登录、地图合集、Scene、基础素材"]
        PGADMIN["pgAdmin 4 容器 · 数据库管理<br/>db.spatialmemory.online<br/>独立登录 / 只读与维护连接"]
        DB[("PostgreSQL + PostGIS 容器<br/>用户、业务数据、空间位置<br/>仅内部访问")]
        SAGE["SAGE 网关 · systemd 服务<br/>选择 GPU、按需启动、故障切换"]
        BACKUP["定时备份任务<br/>每天北京时间 03:30"]

        CADDY -->|"页面和 API 请求"| APP
        CADDY -->|"db 子域名"| PGADMIN
        PGADMIN -->|"内部连接"| DB
        APP -->|"读写数据"| DB
        CADDY -->|"/_sage 路由"| SAGE
        DB -.->|"pg_dump"| BACKUP
    end

    subgraph CLOUD["独立云服务"]
        MEDIA[("OSS 素材存储<br/>spatial-memory-media<br/>图片、视频、音频、模型、二维码")]
        ARCHIVE[("OSS 私有备份存储<br/>spatial-memory-backups<br/>数据库备份文件")]
        GPU["阿里云 PAI-EAS · SAGE 推理<br/>GU30 / L20 / A10 按需选择<br/>核对时均已停止，等待请求启动"]
        WX["微信开放接口<br/>生成小程序二维码"]
        SMS["阿里云号码认证服务<br/>手机验证码"]
        GOOGLE["Google OAuth<br/>授权页、令牌与签名公钥"]
    end

    subgraph HONG_KONG["阿里云函数计算 · 中国香港 · cn-hongkong"]
        GOOGLE_RELAY["FC 3.0 · Google 登录中转<br/>spatial-memory-google-oauth-relay<br/>按需运行 · 128 MiB / 0.05 vCPU"]
    end

    WEB -->|"HTTPS · 页面、API、Google 授权回调"| CADDY
    WEB -->|"访问 Google 授权页"| GOOGLE
    MINI -->|"HTTPS API"| CADDY
    WEB -->|"加载素材"| MEDIA
    MINI -->|"加载素材"| MEDIA
    APP -->|"上传文件、缓存二维码"| MEDIA
    APP --> WX
    APP --> SMS
    APP -->|"POST /token、GET /jwks<br/>HTTPS + 独立调用密钥"| GOOGLE_RELAY
    GOOGLE_RELAY -->|"令牌交换 / 刷新、获取签名公钥"| GOOGLE
    SAGE -->|"旧链路，按需启动、空闲后停止"| GPU
    BACKUP -.->|"上传备份"| ARCHIVE
    CI -.->|"SSH 更新 Compose、Caddy 配置"| CADDY
    CI -.->|"SSH 部署镜像与 Compose 配置"| APP
    FC_DEPLOY -.->|"阿里云 API · 独立发布"| GOOGLE_RELAY
```

Google 授权页由用户浏览器直接访问，授权码随浏览器回调网站 `/api/auth/callback/google`。上海 Next.js 经香港函数交换令牌、获取 Google 公钥，再在上海完成验签、账号关联与会话创建；用户数据仍保存在上海 PostgreSQL，香港函数没有数据库访问权限。

## 服务用途与部署方式

Web 主机是阿里云**轻量应用服务器**，地域 `cn-shanghai`，部署目录 `/opt/spatial-memory`。Docker Compose 项目名为 `spatial-memory`，网络为 `spatial-memory_default`。阿里云返回实例状态 `Running`、业务状态 `Normal`，当前到期时间为 2027-02-20 00:00（北京时间）。巡检时系统盘使用率 59%，可用约 16 GiB。

| 服务 | 用途 | 部署方式与位置 | 核对时状态 |
| --- | --- | --- | --- |
| Caddy | HTTPS、域名跳转、反向代理、证书自动续期 | Compose 的 `caddy`；容器 `spatial-memory-caddy-1`，镜像 `caddy:2-alpine`；挂载 `/opt/spatial-memory/Caddyfile`，证书保存在 `spatial-memory_caddy-data` 卷 | 运行中。域名和原 IP 的 HTTPS 首页均返回 200，跳转保留查询参数 |
| Next.js | Web 页面、管理 API、小程序 API、Better Auth 登录鉴权、上传、识别候选与内容接口 | Compose 的 `app`；容器 `spatial-memory-app-1`，镜像 `spatial-memory:latest`；Node.js 22 + Next standalone，`linux/amd64` | `healthy`。匿名会话接口返回 200 和 `null`，用测试 UUID 查询小程序团队返回 200 和空数组。镜像内有 FFmpeg 和 ffprobe |
| PostgreSQL + PostGIS | 账号会话、团队、地图合集、素材、Scene、投放和空间查询 | Compose 的 `db`；容器 `spatial-memory-db-1`，镜像 `postgis/postgis:17-3.5`；数据库 `spatial_memory`，数据卷 `spatial-memory_db-data` | `healthy`。只读 SQL 确认 PostgreSQL 17.5、PostGIS 3.5.2，数据库处于主库模式，主机端口只绑定回环地址 |
| pgAdmin 4 | 浏览表格、JSON、执行 SQL 和维护数据 | Compose 的 `pgadmin`；镜像 `dpage/pgadmin4:9.18`，独立配置卷 `spatial-memory_pgadmin-data`，512 MiB 内存上限；Caddy 提供 `db.spatialmemory.online` HTTPS | `healthy`。根路径 302 到 `/login`，`/misc/ping` 返回 200 和 `PING`。未登录管理账号，操作见 [pgAdmin 说明](pgadmin.md) |
| SAGE 网关 | 管理 GPU 生命周期、选择合格候选、预热校验和转发图片向量请求；Web 已不再调用，待单独退役 | 主机 Python 虚拟环境 + `sage-fallback.service`，代码位于 `/opt/spatial-memory/sage-fallback`；独立于 Docker Compose | systemd 为 `active`，`/readyz` 返回 200。鉴权查询 `/status` 显示 `off`，无当前候选，保留一条限流记录，详见下节 |
| SAGE 推理 | 原用于将参考图、相机图片转为特征向量；识别已改为小程序本机执行，待单独退役 | 阿里云 PAI-EAS 上海服务，GPU 由网关按需启动；详情见下节 | PAI-EAS 的 5 个服务均为 `Stopped`，运行实例合计 0。未唤醒或测试推理 |
| OSS 素材桶 | 保存媒体、3D 模型、二维码和部分静态资源 | 上海桶 `spatial-memory-media`；应用经 OSS SDK 上传，客户端经公开 HTTPS 地址读取 | `public-read`。抽查缓存图片，HEAD 和跨域预检均为 200，Range 读取为 206 |
| 数据库备份任务 | 导出生产数据库并上传到主机外的存储 | 主机 cron 执行 `/opt/spatial-memory/backup.sh`；`/etc/cron.d/spatial-memory-backup` 配置每天 03:30，服务器时区 `Asia/Shanghai` | cron 运行中。近 30 天每天都有 03:30 的备份，最新文件与 OSS 核对结果见下文 |
| OSS 备份桶 | 保存用于恢复的数据库 dump | 私有桶 `spatial-memory-backups`，对象前缀 `db/`；由备份脚本上传 | `private`。匿名请求最新对象返回 403，`db/` 前缀的 30 天过期规则已启用 |
| 微信开放接口 | 获取 access token、生成合集和 Scene 的小程序码 | Next.js 服务端调用微信 API；生成图片按 `release/trial/develop` 分开缓存在 OSS，access token 缓存在应用进程内 | 生产容器已配应用凭据，到微信的 TLS 握手成功。OSS 有 12 月 18 日的缓存记录，未刷新令牌或生成新码 |
| 阿里云号码认证服务 | 发送、校验手机号验证码 | Next.js 内的 `lib/auth/sms.ts` 调用 Dypnsapi；使用服务端 RAM 凭据，不额外部署短信进程 | 生产容器到 Dypnsapi 的 TLS 握手成功。账号的短信认证统计查询成功，12 月 14–20 日未返回明细。未发短信或验证收码 |
| Google 认证中转 | Google 令牌交换、刷新与签名公钥获取 | FC 3.0 中国香港 `cn-hongkong` 函数 `spatial-memory-google-oauth-relay`；Node.js 20、128 MiB、0.05 vCPU，按需运行；由 [独立脚本](../../scripts/deploy-google-auth-relay.mjs) 发布，配置见 [中转说明](google-auth-relay.md) | 核对了函数、HTTP 触发器和并发上限 2。上海应用容器请求 `/jwks`，无密钥返回 401，带密钥返回 200 和两把 RSA 公钥。未执行真实账号授权 |
| 微信小程序 | 扫码入口、地图内容与 Scene 播放、手机端 AR | 兄弟项目 `spatial-memory-mini-program` 通过微信开发者工具独立编译、上传和发布；通过 `/api/miniapp/*` 访问 Web 后端 | 已验证线上匿名查询。未核验微信后台发布版本、扫码和真机 AR |
| GitHub Actions | 质量检查、镜像构建、Web 部署和冒烟检查 | [Deploy 工作流](../../.github/workflows/deploy.yml)，push `main` 或手动触发 | 工作流已启用。最近一次成功部署的检查、镜像传输、重启与首页冒烟均通过，镜像标签已与主机核对 |

SMTP 邮件发送是可选功能，核对时未配置 `SMTP_HOST` / `SMTP_FROM`。Better Auth 运行在 Next.js 内，没有单独的认证容器。当前主链路不通过 Vercel 或 Supabase；历史迁移记录不代表仍在使用那些服务。

## 域名、端口与请求路径

`www.spatialmemory.online` 和 `spatialmemory.online` 的 DNS A 记录都指向 `139.196.189.102`。实测 `www` 的 HTTP 请求返回 308 转到 HTTPS，裸域名的 HTTPS 请求返回 301 转到 `www`，均保留查询参数。原 IP 的 HTTPS 入口仍可用，供客户端域名切换过渡使用。

`db.spatialmemory.online` 同样指向此主机，由 Caddy 独立路由到 pgAdmin，不经过网站的登录系统。

| 入口 | 可达范围 | 作用 |
| --- | --- | --- |
| TCP 80、TCP/UDP 443 | 公网 → Caddy | HTTP 跳转、HTTPS / HTTP/3 |
| TCP 22 | 运维与 CI → 主机 SSH | 部署、只读检查、数据库隧道 |
| `app:3000` | Docker 内部网络 | Caddy 转发到 Next.js；未映射为主机公网端口 |
| `pgadmin:80` | Docker 内部网络 | Caddy 转发到数据库管理页面；未映射主机端口 |
| `db:5432` / `127.0.0.1:5432` | 应用容器 / 主机回环 | 应用数据库访问；外部运维通过 SSH 隧道进入 |
| `172.18.0.1:18080` | 主机 Docker 网桥 | SAGE 网关；原 `SAGE_EAS_ENDPOINT` 指向此地址，Web 已不再读取 |
| `/_sage/*` | 经 Caddy 的 HTTPS 入口 | 去掉前缀后转发至网关；`/health`、`/embed`、`/status` 仍需网关 Token |
| `spatialth-relay-vsuiocyxbq.cn-hongkong.fcapp.run` | 公网 HTTPS 入口，函数校验独立调用密钥 | 香港 Google 中转，仅支持 `POST /token` 和 `GET /jwks`；调用密钥只在服务端配置 |

典型请求路径：

- 管理与扫码：客户端 → Caddy → Next.js → PostgreSQL。素材和 Scene 保存即生效，引用通过 ID 读取当前内容。
- 文件：浏览器上传原文件 → Next.js `/api/upload` 授权并压缩/转码 → OSS；浏览器和小程序按最终媒体 URL 加载文件，网页部分图片也经过 Next.js 图片优化接口。Docker runner 包含 FFmpeg/ffprobe，sharp 随服务端依赖打包；缺少转码运行时会拒绝音频上传，不保存未转换文件。
- 视频原文件最大 512 MiB / 5 分钟，图片/匹配图/音频最大 32 MiB。视频最终大小按 512 kbps 视频 + 32 kbps 音频控制，不再限制 5 MiB；其他素材最终对象仍最大 5 MiB。multipart 上限 513 MiB；上传端点绕过 Next proxy 请求体复制并流式落盘，路由继续校验会话和团队权限。主/备用 Caddy 仅对 `/api/upload` 开放 540 MB（十进制），其他请求仍为 35 MB。生产启动预加载 `scripts/standalone-http.cjs`，将 Node 接收请求期限从 5 分钟提高至 15 分钟，保留请求头 60 秒期限；视频编码最多 300 秒。发布需要重建镜像并加载配套 Caddy 配置，不能仅替换客户端资源。
- 识别：小程序 → Next.js 候选接口读取附近参考图 → 手机端比对 → Next.js 内容接口返回关联投放；相机图片不上传，Web 不调用 SAGE。
- Google 登录：浏览器访问 Google 授权页 → 浏览器回调 Caddy / Next.js → 香港 FC → Google 令牌与公钥接口 → Next.js 验签并在 PostgreSQL 中创建或关联账号、保存会话。

## SAGE 独立部署与运行策略

匹配点识别已改为小程序本机执行，Web 不再调用 SAGE。场景 VPS 使用独立的定位服务。SAGE 仍保留旧网关和 5 个已停止的推理服务，退役与计费需单独处理。

本次查询到 `phase=off`、`candidate=null`、`next_retry=0`，`last_error` 仍为 `Throttling`。主机日志中最近一次同类记录在 2026-12-18 00:26（北京时间），巡检前 24 小时内未见同类记录。未执行冷启动，无法据此判断下次启动能否成功。

网关与模型源码位于兄弟项目 `ai-location`，主要说明在 `ai-location/deploy/sage/fallback/README.md`。**Web 的 GitHub Actions 和 `npm run deploy` 不会更新这两项服务。**

- 网关：Python 程序、虚拟环境和依赖部署到 `/opt/spatial-memory/sage-fallback`，由 systemd 管理；私有配置与云凭据在 `/etc/sage-fallback/`，恢复状态在 `/var/lib/sage-fallback/state.json`。更新后通过 systemd 重启并核对状态。
- 模型：通过 `ai-location/deploy/sage/` 的部署工具与阿里云 PAI-EAS 管理接口更新。模型、容器、规格或挂载变化需重新验证候选资格并更新网关注册表，不能只更新某个推理服务就视为全部发布完成。
- 正式候选按顺序尝试：GU30 32 核 `sage_qual_gu30_32_1014` → L20 `sage_qual_l20_1014` → A10 `sage_anchor_gpu`。名字含 `qual` 的前两项已用于正式调度。
- 两个未通过资格验证的服务 `sage_qual_gu30_1014`（8 核）、`sage_qual_gu30_16_1014`（16 核）保持停止，不参与自动启动。
- 顺序启动与回退，确认旧实例释放后才启动下一个；有需求时启动，空闲 1800 秒后释放。首次请求可能经历冷启动或缺货等待，不代表模型随时已就绪。
- `/readyz` 仅检查网关存活；带 Token 的 `/status` 只读状态。**`/health` 和 `/embed` 会登记需求，不能用作保持空闲时的定时巡检。**

## Web 发布方式

日常自动部署以 [Deploy](../../.github/workflows/deploy.yml) 和 [质量检查](../../.github/workflows/ui-quality.yml) 为准：

1. push `main` 或手动运行工作流，先完成 `npm run check`（类型、零警告 lint、离线回归、生产构建）以及隔离 PostGIS 的迁移、服务、路由与上传去重测试。
2. 构建 `linux/amd64` 的 `spatial-memory:<commit SHA>` 镜像。`NEXT_PUBLIC_*` 在构建时写入前端包，修改这类配置需要重新构建。
3. 经 SSH 对目标数据库运行只读部署门禁，核对迁移账本和实际结构；缺迁移或残留旧结构时阻止部署。
4. 使用 `docker save | gzip` 经 SSH 传输镜像，再在服务器 `docker load`；当前链路不使用镜像仓库。复制 Compose、Caddy 和备份脚本，保留服务器 `/opt/spatial-memory/.env`。
5. 将目标镜像标为 `spatial-memory:latest`，执行 Compose 更新、Caddy reload，最后访问首页做 HTTP 200 冒烟检查。

手工发布入口是 [`scripts/deploy.sh`](../../scripts/deploy.sh)（`npm run deploy`）：本地构建后走相同的 SSH 传输方式，并安装备份 cron。与 CI 不同，**手工脚本会用所选环境文件覆盖服务器 `.env`**；应先核对该文件，避免覆盖现有域名、SAGE 或凭据配置。

部署配置索引：[`Dockerfile`](../../Dockerfile)、[`docker-compose.yml`](../../deploy/docker-compose.yml)、[`Caddyfile`](../../deploy/Caddyfile)、[`env.example`](../../deploy/env.example)。密钥、服务器 `.env`、SAGE 私有注册表和数据库 dump 均不提交 Git。

pgAdmin 的首次 secret 和数据库角色需按 [部署说明](pgadmin.md) 初始化；后续 Web 部署同步其公开配置与镜像，保留账号配置卷和私有凭据。

### 错误日志的版本与堆栈还原

镜像构建参数 `APP_RELEASE` 为提交号（CI 用 `github.sha`，手工脚本用镜像标签），写入每条 `error_log` 的 `context.release`；未提供时本地构建读取 Git，Docker 构建记为 `dev`。生产构建生成不带 `sourceMappingURL` 的客户端 source map，`scripts/extract-client-sourcemaps.mjs` 将其从公开的 `.next/static` 移到 `.next/client-sourcemaps`，镜像单独复制该目录。`/api/errors` 只用当前版本的 map 把浏览器堆栈还原到 `context.stack_original`；旧版本页面上报的堆栈保持原样。

### 服务端素材缩略图（2026-11-04）

视频上传在服务端用 FFmpeg 截帧，模型上传用无头 Chromium / Three.js 生成图片；替换主文件时同时更新图片。生产镜像安装与锁定的 `playwright-core` 匹配的 Chromium headless shell 及系统依赖，Next standalone 包含本地渲染器、Draco 与 Meshopt 解码器。部署后应实际运行一次模型渲染验证 Linux 软件 WebGL，不能只检查首页。

生产已应用 `20261104000000_upload_thumbnails.sql`，素材、资源、场景、投放及既有回执的数据指纹保持一致。迁移前完整备份已恢复到隔离库验证；本机备份与核对记录位于 `.local-db-backups/release-20261104-thumbnails/`。历史已补齐 137 个模型、5 个视频，6 条源文件异常及运行方法见 [素材缩略图](../assets/asset-thumbnails.md)。

### OSS 媒体跨域与浏览器缓存（2026-10-29）

本次复核素材桶 `spatial-memory-media` 的 CORS 规则，来源为 `*`，方法为 `GET` / `HEAD`，允许请求头 `*`，暴露 `ETag` / `Content-Length`，预检缓存 86400 秒，已开启 `ResponseVary=true`。实测无 Origin、本地 Origin 和线上 Origin 三种请求均返回 `Vary: Origin`，后两者还返回 `Access-Control-Allow-Origin: *`。此规则只允许跨域读取，不允许浏览器跨域上传或删除。

这次在 Chrome 复现了原音频 URL 加载失败，而同一文件使用新缓存键可以播放；仅重新获取该音频的缓存后，原 URL 也恢复。音频文件和编码没有修改。修改 CORS 配置不会自动失效浏览器已经缓存的旧响应；遇到旧页面仍报缺少 `Access-Control-Allow-Origin`，先保存未保存的场景，再重新加载；必要时在开发者工具禁用缓存后刷新一次。不要通过移除视频的 `crossOrigin` 来处理，WebGL 视频纹理仍需要 CORS。

排查时分别发送不带 Origin、带 `Origin: http://localhost:3000` 和带线上 Origin 的请求：三者均应有 `Vary: Origin`，后两者应有匹配的 `Access-Control-Allow-Origin`。同时检查 `Range` 请求返回 206 及其预检是否成功。预检缓存时间与对象的一年 `Cache-Control` 是两个独立设置；无需为了修复 CORS 禁用素材的长期缓存。配置说明见 [OSS CORS](https://help.aliyun.com/zh/oss/user-guide/configure-cross-origin-resource-sharing) 和 [PutBucketCors / ResponseVary](https://help.aliyun.com/zh/oss/developer-reference/putbucketcors)。

### 登录配置与 Google 网络依赖

新用户通过 Google 或中国大陆手机号注册，存量邮箱保留密码登录；密码重置仅支持手机号验证码。此改动不需要数据库迁移，认证回归由 `scripts/test-sms-auth.cjs` 纳入 CI。

Google 的 `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` 保存于服务器 `/opt/spatial-memory/.env`，回调地址为 `https://www.spatialmemory.online/api/auth/callback/google`。生产凭据已于 2026-10-19 配置，重建应用容器后生效；凭据不进入仓库或镜像。

上海主机无法直连 Google，因此服务端请求通过中国香港 FC 中转。`GOOGLE_RELAY_URL` 和 `GOOGLE_RELAY_SECRET` 保存在 `/opt/spatial-memory/.env`，网站仍负责 OAuth state、PKCE、Google JWT 验签、账号关联与会话。香港函数没有数据库访问权限。用户浏览器仍须能打开 Google 授权页；真实账号授权与自动化测试的验证范围见 [中转说明](google-auth-relay.md)。

## 数据库迁移、备份与恢复边界

生产数据库已在 2026-10-19 完成团队内容模型迁移。后续改表仍需遵循以下顺序，部署脚本不会自动执行迁移：

1. 获取目标库完整备份，在隔离副本验证迁移及数据保留；需要破坏性升级时安排停写，并在停写后获取最新备份。
2. 经 [`scripts/db-tunnel.sh`](../../scripts/db-tunnel.sh) 连接目标库，按 [迁移手册](content-model-migration-runbook.md) 执行 `npm run db:migrate`，核对迁移账本、引用和归档。
3. 运行只读部署门禁，再发布匹配结构的 Web；涉及客户端协议变化时协调小程序独立发布和验收。

[`deploy/backup.sh`](../../deploy/backup.sh) 使用 PostgreSQL custom 格式压缩导出，保存为 `/opt/spatial-memory/backups/spatial-memory-<时间>.dump`，随后上传到私有 OSS 的 `db/` 前缀。本地通过 `find -mtime +3` 清理旧 dump。已通过 OSS API 核对 `expire-backups` 规则，`db/` 前缀下的对象在 30 天后过期。

2026-11-22 至 12-21 每天均有一份 03:30 的定时备份。最新的 `spatial-memory-20261221-033001.dump` 于北京时间 03:30:03 上传，大小 5,413,828 字节。主机文件的大小与 MD5 分别匹配 OSS 对象大小与 ETag，`pg_restore -l` 可读本机备份目录。本次未将数据恢复到隔离库。

这些 dump 备份数据库内容，不包含 OSS 媒体文件、服务器配置或 SAGE 凭据。数据库文件与 Caddy 证书使用持久卷；替换应用容器不会清空它们。恢复时需匹配数据库结构与应用版本，删表删列之后不能只回滚旧应用镜像；详见迁移手册。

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
aliyun ossutil api list-objects-v2 --bucket spatial-memory-backups --prefix db/ \
  --region cn-shanghai --output-format json | \
  jq '{IsTruncated,latest: ([.Contents[] | select(.Key | endswith(".dump"))] | max_by(.LastModified) | {Key,LastModified,Size})}'
```

身份查询成功只证明凭据有效。各项服务仍需单独核验权限。本次 FC 列举触发器返回 `AccessDenied`，按已知名称查询 `authenticated-http` 成功，地址与实际访问的中转入口一致。不要将完整的函数配置或登录凭据复制进巡检记录。

### 主机和公网入口

本次通过轻量应用服务器云助手执行只读检查。已有 SSH 权限时也可使用以下命令，不会迁移数据库或唤醒 GPU。

```bash
ssh root@139.196.189.102 'cd /opt/spatial-memory && docker compose ps'
ssh root@139.196.189.102 'docker image inspect "$(docker inspect --format "{{.Image}}" spatial-memory-app-1)" --format "{{json .RepoTags}}"'
ssh root@139.196.189.102 'systemctl status sage-fallback --no-pager'
ssh root@139.196.189.102 'curl --fail --silent --show-error http://172.18.0.1:18080/readyz'
ssh root@139.196.189.102 'tail -n 10 /var/log/spatial-memory-backup.log'
curl --head https://www.spatialmemory.online/
curl --fail --silent --show-error https://db.spatialmemory.online/misc/ping
curl --fail --silent --show-error https://www.spatialmemory.online/_sage/readyz
```

`/readyz` 成功只表示网关存活，不表示 GPU 已启动；首页成功也不覆盖短信、识别或手机 AR 全链路。更新域名、端口、Compose、GPU 候选、备份策略或小程序发布状态时，同时更新本文的核对日期与对应条目。

服务职责以本文和部署配置为准；数据库升级与恢复统一查阅 [迁移手册](content-model-migration-runbook.md)。上文运行状态仅代表文首标注的核对日期。
