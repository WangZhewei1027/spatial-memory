# 线上部署与服务说明

**2026-12-21（北京时间）**。上海轻量应用服务器保留 2 核 2 GiB 规格。发布前线上版本为 `3c614ec9`，正式入口 <https://www.spatialmemory.online/> 返回 200。本版常驻服务为 Caddy、Next.js、PostgreSQL 和模型缩略图工作进程。pgAdmin 改为按需启停，旧 SAGE 网关已停用。

地图合集、Scene、基础素材和活动共用上海的 Next.js 应用与 PostgreSQL。媒体与数据库备份分别存放在两个上海 OSS 桶中。Google 登录经香港函数中转。小程序的图像匹配在设备端完成。

## 数据库与发布范围

已在隔离副本演练并在生产库应用下方 6 项迁移。[只读部署检查](../../scripts/db/deployment-check.mjs)通过，素材、资源、场景、投放及活动的数据指纹与迁移前一致。

| 功能 | 本次迁移，按执行顺序 |
| --- | --- |
| [场景 VPS 地图](../scenes/scene-vps.md) | `20261209000000_vps_map_versions.sql` |
| [林路](../workbench/forest.md) | `20261213000000_forest_activity.sql`、`20261215000000_forest_plane_offset.sql`、`20261215010000_forest_direct_planting.sql`、`20261216000000_forest_independent_trees.sql` |
| [模型异步缩略图](../assets/asset-thumbnails.md) | `20261221000000_model_thumbnail_jobs.sql` |

VPS 地图桶的 ACL 为私有，抽查对象匿名读取返回 403。生产应用容器尚未配置 `VPS_OSS_BUCKET`、`VPS_WORKER_URL` 和 `VPS_WORKER_TOKEN`，生产 VPS 上传和定位功能尚未启用。小程序需单独确认发布版本和真机结果。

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
        PGADMIN["pgAdmin 4 容器 · 按需启动<br/>db.spatialmemory.online<br/>独立登录 / 只读与维护连接"]
        DB[("PostgreSQL + PostGIS 容器<br/>用户、业务数据、空间位置<br/>仅内部访问")]
        WORKER["模型缩略图容器<br/>单任务渲染"]
        BACKUP["定时备份任务<br/>每天北京时间 03:30"]

        CADDY -->|"页面和 API 请求"| APP
        CADDY -->|"db 子域名"| PGADMIN
        PGADMIN -->|"内部连接"| DB
        APP -->|"读写数据"| DB
        WORKER -->|"领取任务、提交封面"| DB
        DB -.->|"pg_dump"| BACKUP
    end

    subgraph CLOUD["独立云服务"]
        MEDIA[("OSS 素材存储<br/>spatial-memory-media<br/>图片、视频、音频、模型、二维码")]
        ARCHIVE[("OSS 私有备份存储<br/>spatial-memory-backups<br/>数据库备份文件")]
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
    WORKER -->|"读取模型、写入封面"| MEDIA
    BACKUP -.->|"上传备份"| ARCHIVE
    CI -.->|"SSH 更新 Compose、Caddy 配置"| CADDY
    CI -.->|"SSH 控制发布"| APP
    CI -.->|"上传缺少的镜像层"| ARCHIVE
    ARCHIVE -.->|"内网下载并核验"| APP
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
| 模型缩略图 | 在素材保存后生成 PNG | Compose 的 `model-thumbnail` 与 Web 使用同一镜像，限制 1 CPU、640 MiB 内存和 3 个数据库连接 | 单并发，无公网端口，队列和重试记录保存在 PostgreSQL |
| pgAdmin 4 | 数据库管理 | Compose 的 `admin` 配置组，保留 `spatial-memory_pgadmin-data` 卷和私有凭据 | 默认关闭，管理域名返回 503，见 [按需启停](pgadmin.md) |
| SAGE 网关 | 已退役的图片特征网关 | 主机 `sage-fallback.service` | 进程已停止并禁用自启 |
| SAGE 推理 | 保留已停止的模型服务 | 阿里云上海 PAI-EAS | 5 个服务均为 `Stopped`，运行实例合计 0 |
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
| `/_sage/*` | 经 Caddy 的 HTTPS 入口 | 已退役，直接返回 HTTP 410 |
| `spatialth-relay-vsuiocyxbq.cn-hongkong.fcapp.run` | 公网 HTTPS 入口，函数校验独立调用密钥 | 香港 Google 中转，仅支持 `POST /token` 和 `GET /jwks`；调用密钥只在服务端配置 |

典型请求路径：

- 管理与扫码：客户端 → Caddy → Next.js → PostgreSQL。素材和 Scene 保存即生效，引用通过 ID 读取当前内容。
- 文件：浏览器上传原文件 → Next.js `/api/upload` 授权并压缩/转码 → OSS；浏览器和小程序按最终媒体 URL 加载文件，网页部分图片也经过 Next.js 图片优化接口。Docker runner 包含 FFmpeg/ffprobe，sharp 随服务端依赖打包；缺少转码运行时会拒绝音频上传，不保存未转换文件。
- 视频原文件最大 512 MiB / 5 分钟，图片/匹配图/音频最大 32 MiB。视频最终大小按 512 kbps 视频 + 32 kbps 音频控制，不再限制 5 MiB；其他素材最终对象仍最大 5 MiB。multipart 上限 513 MiB；上传端点绕过 Next proxy 请求体复制并流式落盘，路由继续校验会话和团队权限。主/备用 Caddy 仅对 `/api/upload` 开放 540 MB（十进制），其他请求仍为 35 MB。生产启动预加载 `scripts/standalone-http.cjs`，将 Node 接收请求期限从 5 分钟提高至 15 分钟，保留请求头 60 秒期限；视频编码最多 300 秒。发布需要重建镜像并加载配套 Caddy 配置，不能仅替换客户端资源。
- 识别：小程序 → Next.js 候选接口读取附近参考图 → 手机端比对 → Next.js 内容接口返回关联投放；相机图片不上传，Web 不调用 SAGE。
- Google 登录：浏览器访问 Google 授权页 → 浏览器回调 Caddy / Next.js → 香港 FC → Google 令牌与公钥接口 → Next.js 验签并在 PostgreSQL 中创建或关联账号、保存会话。

## SAGE 网关退役

小程序已在设备端执行匹配，Web 不再调用 SAGE。场景 VPS 使用独立服务。已检查调用记录和 EAS 实例，执行 `systemctl disable --now sage-fallback.service`。Caddy 不再代理旧路径，主机网桥的 18080 端口应无监听。保留主机部署文件、私有配置和停止的 EAS 服务定义供恢复。旧版调度机制见兄弟项目 `ai-location/deploy/sage/fallback/README.md`。不要调用可启动 GPU 的旧健康检查或推理接口。

## Web 发布方式

日常自动部署以 [Deploy](../../.github/workflows/deploy.yml) 和 [质量检查](../../.github/workflows/ui-quality.yml) 为准：

1. push `main` 或手动运行工作流，先完成 `npm run check`（类型、零警告 lint、离线回归、生产构建）以及隔离 PostGIS 的迁移、服务、路由与上传去重测试。
2. BuildKit 构建 `linux/amd64` 的 OCI 镜像，使用 GitHub Actions 缓存。系统运行环境、Playwright、Next 跟踪出的 Linux 依赖、应用和静态文件分层。构建时执行模型渲染测试，并把提交号写入镜像标签与应用。
3. 通过 SSH 运行目标库的只读迁移门禁。部署需要已有的 `DEPLOY_SSH_KEY` 密钥、`DEPLOY_HOST` 变量和 `DEPLOY_HOST_KEY` 变量。主机公钥格式为 `ssh-ed25519 <base64>`，更换时从可信云控制台核对后再更新。
4. [发送脚本](../../deploy/ci/ship.sh)把校验清单交给[服务器脚本](../../deploy/ci/host.sh)。服务器通过 `ctr -n moby` 只读提取本机已有的相同 SHA-256 数据块。缺少缓存或没有可用的 ctr 时，仍通过 OSS 传输缺失内容。需要支持 OCI 导入和并行 curl 的主机。现有 Docker 29 使用 containerd 存储。
5. 服务器用现有镜像中的 [OSS SDK](../../deploy/ci/oss.mjs) 签发有效期 30 分钟、限单个对象的 PUT 地址。GitHub 通过 HTTPS 将缺失数据分成 8 MiB 片，最多并行上传 8 片。服务器从上海内网取回。整包 SHA-256、重组后的全部文件及导入镜像的提交标签均须通过验证。SSH 仅传递控制命令、签名链接、校验清单和小型配置文件，服务器保留原 `.env`。
6. 验证 Compose 和 Caddy 配置，保存上一镜像标识与配置，更新 Web 和渲染容器，检查健康状态并重载 Caddy。切换期间失败会尝试恢复上一镜像和配置。GitHub 最后单独检查公网首页，失败时需排查公网和容器状态。部署不执行数据库迁移。

GitHub Actions 的任务摘要会列出复用的数据块数量、完整 OCI 与实际上传的字节数、分片数及各阶段耗时。临时文件位于私有备份桶 `ops/deploy/<运行编号>-<尝试编号>-<随机值>/` 下，部署结束由脚本删除。签名过期不会自动删除文件。若执行机被强制终止或清理失败，核查对应运行的临时前缀及服务器的同名 `.deploy-*` 目录，勿操作数据库备份的 `db/` 前缀。GitHub 不需要配置阿里云长期密钥。

手工发布入口 [`scripts/deploy.sh`](../../scripts/deploy.sh) 仍使用 SSH 传输完整镜像，并安装备份 cron。**手工脚本会用所选环境文件覆盖服务器 `.env`**，执行前先核对域名和凭据。

部署配置索引：[`Dockerfile`](../../Dockerfile)、[`docker-compose.yml`](../../deploy/docker-compose.yml)、[`Caddyfile`](../../deploy/Caddyfile)、[`env.example`](../../deploy/env.example)。密钥、服务器 `.env`、SAGE 私有注册表和数据库 dump 均不提交 Git。

pgAdmin 的首次 secret 和数据库角色需按 [部署说明](pgadmin.md) 初始化；后续 Web 部署同步其公开配置与镜像，保留账号配置卷和私有凭据。

### 错误日志的版本与堆栈还原

镜像构建参数 `APP_RELEASE` 为提交号（CI 用 `github.sha`，手工脚本用镜像标签），写入每条 `error_log` 的 `context.release`；未提供时本地构建读取 Git，Docker 构建记为 `dev`。生产构建生成不带 `sourceMappingURL` 的客户端 source map，`scripts/extract-client-sourcemaps.mjs` 将其从公开的 `.next/static` 移到 `.next/client-sourcemaps`，镜像单独复制该目录。`/api/errors` 只用当前版本的 map 把浏览器堆栈还原到 `context.stack_original`；旧版本页面上报的堆栈保持原样。

### 服务端素材缩略图（2026-12-21）

视频上传在服务端用 FFmpeg 截帧，模型在保存后由独立容器使用 Chromium 和 Three.js 渲染。替换主文件会先移除旧封面。生产镜像安装与锁定的 `playwright-core` 匹配的 Chromium headless shell 及系统依赖，Next standalone 包含本地渲染器、Draco 与 Meshopt 解码器。部署后应实际运行一次模型渲染验证 Linux 软件 WebGL，不能只检查首页。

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
ssh root@139.196.189.102 'tail -n 10 /var/log/spatial-memory-backup.log'
curl --head https://www.spatialmemory.online/
curl --head https://db.spatialmemory.online/misc/ping
curl --head https://www.spatialmemory.online/_sage/readyz
```

pgAdmin 关闭时返回 503，旧网关路径返回 410。首页成功不覆盖短信、识别或手机 AR 全链路。更新域名、端口、Compose、GPU 候选、备份策略或小程序发布状态时，同时更新本文的核对日期与对应条目。

服务职责以本文和部署配置为准；数据库升级与恢复统一查阅 [迁移手册](content-model-migration-runbook.md)。上文运行状态仅代表文首标注的核对日期。
