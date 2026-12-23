# Web 部署流程与原理

**代码进入 `main` 后，GitHub Actions 自动发布 Web 和模型缩略图进程。** 两个容器运行同一份 Linux 镜像。GitHub 负责构建，上海服务器负责复用本机数据、校验镜像和切换容器。生产数据库迁移、小程序、VPS 地图导入容器，以及[手机定位、模型封面渲染和 Google 登录函数](production-deployment.md#函数计算)分别发布。

日常发布看[操作与验收](#操作与验收)，分析速度看[耗时实测](#如何解读发布耗时)，发布失败看[排查与回退](#排查与回退)。线上主机、端口、备份和资源分配见[生产环境总览](production-deployment.md)。

## 从提交到上线

```mermaid
sequenceDiagram
    participant CI as GitHub Actions
    participant Host as 上海服务器
    participant OSS as 上海私有 OSS
    CI->>CI: 质量检查通过后构建 Linux 镜像
    CI->>Host: SSH 提交只读 SQL
    Host-->>CI: 生产库迁移和结构检查通过
    CI->>Host: 发送小型配置、脚本和校验清单
    Host->>Host: 从 containerd 提取相同数据块
    Host-->>CI: 返回已复用的文件名
    CI->>CI: 打包其余文件并切片
    CI->>Host: 请求指定数量的上传链接
    Host-->>CI: 返回限时 PUT 链接
    CI->>OSS: HTTPS 并行上传分片
    CI->>Host: 发送包摘要和目标提交号
    Host->>OSS: 经内网下载分片
    Host->>Host: 校验、重组并导入完整镜像
    Host->>Host: 切换容器、重载 Caddy、核对镜像
    Host->>OSS: 删除本次临时分片
    CI->>Host: 从公网访问首页，预期 HTTP 200
```

1. **触发与检查。** [Deploy](../../.github/workflows/deploy.yml) 接收 `main` 推送或手动触发。生产发布共用 `deploy-production` 并发组，新的触发不会取消正在执行的发布。只改文档时，在提交说明中加 `[skip ci]` 可以跳过检查和发布，线上容器不会重启。[质量工作流](../../.github/workflows/ui-quality.yml) 并行运行 `npm run check` 和隔离 PostGIS 上的迁移、服务及路由测试。两项都通过后才开始 `deploy` 任务，其超时为 40 分钟。
2. **构建与生产库核对。** BuildKit 按 [Dockerfile](../../Dockerfile) 构建 `linux/amd64` 镜像，输出 OCI 目录。构建时用样例 GLB 测试渲染 512 × 512 PNG。随后通过 SSH 在生产库运行[只读 SQL](../../scripts/db/deployment-check.mjs)，核对迁移账本、关键字段及约束。缺少迁移时发布停止，按[迁移手册](content-model-migration-runbook.md)单独处理。
3. **传输与校验。** [ship.sh](../../deploy/ci/ship.sh) 在 GitHub 执行机上计算文件摘要，[host.sh](../../deploy/ci/host.sh) 在服务器提取可复用的文件。[oss.mjs](../../deploy/ci/oss.mjs) 签发临时链接。服务器下载缺少的部分后，先验证传输包，再验证完整目录中的每个文件，最后执行 `docker load` 并核对镜像的提交标签。
4. **切换与验收。** 服务器验证 [Compose](../../deploy/docker-compose.yml) 和 [Caddy](../../deploy/Caddyfile) 配置，记录旧镜像 ID，备份即将覆盖的配置。把 `spatial-memory:<完整提交号>` 标为 `spatial-memory:latest` 后运行 Compose，最多等 180 秒。随后重载 Caddy，检查 `app` 和 `model-thumbnail` 的实际镜像 ID。GitHub 最后从公网检查首页，最多请求 12 次。

当前只有一台主机。容器重建期间可能短暂返回 502，工作流的最终首页检查通过也不能证明切换期间没有中断。

## 增量发生在哪里

| 机制 | 对比依据 | 省下的工作 | 在哪里看 |
| --- | --- | --- | --- |
| GitHub 上的 BuildKit 构建缓存 | 构建指令及其输入是否可复用 | 重复安装依赖、准备运行环境等构建步骤 | `Build Linux OCI image` 日志中的 `CACHED` |
| 服务器上的镜像数据复用 | 目标文件的 SHA-256 与本机已有内容是否相同 | 跨境上传和内网下载相同数据 | Actions 摘要中的 `Reused`、`OCI bytes`、`OSS bytes` |

### 构建时如何分层

工作流用 `cache-from: type=gha` 读取 GitHub Actions 上一次保存的构建缓存，并用 `cache-to: type=gha,mode=max` 保存可复用的中间步骤。Dockerfile 先复制依赖清单、锁文件和共享 Scene 包并执行 `npm ci`，之后才复制其余源码。只改页面时通常能跳过依赖安装，`APP_RELEASE` 随提交变化，应用仍需重新构建。

镜像把 Node.js 和系统库、FFmpeg 与 Chromium、Playwright、Next.js 追踪出的 Linux 依赖、应用代码、静态文件、客户端源映射和缩略图程序分层保存。构建时将 `.next/standalone/node_modules` 移到 `.next/traced_modules`，再将它作为独立层复制到运行镜像。即使 Next.js 生成了新的构建 ID，只要依赖层的字节相同，服务器仍能复用它。

例如，只改一个页面时，应用包、静态脚本和源映射可能一起变化。服务器会取回发生变化的完整数据块。更新 Chromium 或基础镜像则可能连较大的系统层也要重新传输。Git 的变更行数无法直接预测传输量。

### 传输时如何找出缺少的文件

GitHub 通过 SSH 传指令和小文件，大文件经 OSS 中转。这样可以并行传输多个分片，服务器再从同地域的 OSS 内网地址下载。单个请求遇到临时网络错误时，curl 最多重试 3 次。

OCI 是这里使用的容器镜像存储格式。`index.json` 指向镜像清单，`blobs/sha256/` 存放按内容摘要命名的文件，包含压缩镜像层、配置和清单等。一个数据块称为一个 blob，大小各不相同。

- GitHub 为 `index.json`、`oci-layout` 和全部 blob 生成 SHA-256 清单。服务器通过 `ctr -n moby content ls` 查找已有内容，用 `content get` 将命中的 blob 提取到发布目录。只有提取成功的文件才会从待传清单中移除。无法列举缓存时，脚本回到全量传输。
- GitHub 把两个顶层文件和缺少的 blob 放进 `delta.tar`。若服务器缺少指定版本的 pgAdmin 镜像，脚本也会把该镜像附在包里，pgAdmin 仍默认关闭。
- `delta.tar` 按 **8 MiB** 切成 `part-000`、`part-001` 等独立对象，最后一片可小于 8 MiB。上传最多并行 8 片，下载最多并行 4 片。签名脚本接受 1 至 128 片，因此单次传输包上限为 **1 GiB**，包含 tar 开销和可能附带的 pgAdmin 镜像。
- 服务器按编号拼回 `delta.tar`，用经 SSH 收到的包摘要校验，再解包到已有缓存文件的目录。目录全量校验通过后导入镜像，验证 `org.opencontainers.image.revision` 与目标提交号相同。

**blob 决定哪些内容需要传，分片决定如何并行传。** 即使全部 blob 命中，顶层文件、打包、磁盘读取、校验和导入仍有成本。

## 发布依赖与凭据

| 位置 | 配置与作用 |
| --- | --- |
| GitHub 的 `production` 发布任务 | `DEPLOY_SSH_KEY` 为 SSH 私钥 Secret。`DEPLOY_HOST` 指向主机，`DEPLOY_HOST_KEY` 保存经核对的主机公钥，格式为 `ssh-ed25519 <base64>`。主机密钥变更时先通过可信云控制台核实 |
| GitHub 构建变量 | `NEXT_PUBLIC_SITE_URL`、`NEXT_PUBLIC_MEDIA_BASE_URL`、可选的 `NEXT_PUBLIC_TIANDITU_KEY` 在构建时写入客户端。`APP_RELEASE` 取 Git 提交号。修改公开构建参数后需重新构建 |
| 上海服务器 | `/opt/spatial-memory/.env` 保留在主机。签名使用 `OSS_REGION`、服务端的阿里云访问凭据和 `BACKUP_BUCKET`，桶名默认 `spatial-memory-backups`。常规发布保留 [pgAdmin 私有凭据](pgadmin.md)和数据卷 |
| 私有 OSS | 数据库备份放在 `db/`。临时分片放在 `ops/deploy/<运行标识>/`，与公开素材桶分离。运行标识由 Actions 运行编号、尝试编号和 16 位随机十六进制字符串组成 |

服务器用本机 `spatial-memory:latest` 启动一个禁用网络的临时容器，在里面运行 OSS SDK 签名。每个签名绑定操作和单个对象，有效期 30 分钟。GitHub 无需保存阿里云长期密钥，只收到 PUT 链接，经标准输入交给 curl。内网 GET 和 DELETE 链接留在服务器。`ship.sh` 在退出时通过 SSH 请求主机删除本次分片和临时目录。排查时不要输出签名链接、整份环境文件或包含密钥的容器配置。

**首次建机需先初始化。** 本流程依赖主机已有能加载 `ali-oss` 的应用镜像、现有 Compose 项目、可用的数据库与 Caddy 容器、配置文件和 pgAdmin 私有凭据。主机需支持 OCI 镜像导入和 curl 并行传输。生产使用 Docker 29 和 containerd 的 `moby` 命名空间。

## 操作与验收

### 发布或重跑

日常将变更合入 `main` 后，在 [Deploy 运行列表](https://github.com/WangZhewei1027/spatial-memory/actions/workflows/deploy.yml) 按提交号找到对应运行。也可以从 Web 仓库执行以下只读命令。

```bash
gh run list --workflow deploy.yml --branch main --limit 5
```

先核对提交号与运行编号。下例使用首次 OSS 发布的编号，检查其他发布时替换 `RUN_ID`。

```bash
RUN_ID=50756301246
gh run view "$RUN_ID" --json headSha,status,conclusion,url
# 仅在运行失败时查看失败步骤的日志
gh run view "$RUN_ID" --log-failed
```

需要重新发布当前 `main` 时，可在 Actions 选择 **Deploy → Run workflow → main**。这会真正更新生产环境。重试历史运行前先核对它指向的提交，避免覆盖更新的版本。

| 入口 | 构建与传输 | 主机配置 |
| --- | --- | --- |
| 推送 `main` 或手动触发 GitHub Actions | GitHub 构建，OSS 传输差异，SSH 执行切换 | 保留服务器 `.env`，同步部署文件 |
| 本地 [`npm run deploy`](../../scripts/deploy.sh) | 本机构建，SSH 传输完整镜像 | **用选定的环境文件覆盖服务器 `.env`**，并安装备份 cron |

### 判断是否真正上线

先从 Actions 取得目标 `headSha`。在上海主机运行下面的只读检查。两个服务的 `revision` 应与目标提交一致，`image` 应相同，容器均应为 `healthy`。

```bash
cd /opt/spatial-memory
docker compose ps
for service in app model-thumbnail; do
  docker inspect --format '{{.Name}} revision={{index .Config.Labels "org.opencontainers.image.revision"}} image={{.Image}} health={{.State.Health.Status}}' \
    "$(docker compose ps -q "$service")"
done
```

工作流只自动检查首页。发布后可在主机外检查两个公网入口。首页和匿名会话均预期返回 200。若这次涉及模型上传，还应查看后台任务是否完成，详见[缩略图排查](../assets/asset-thumbnails.md)。

```bash
curl -sS -o /dev/null -w 'home %{http_code}\n' https://www.spatialmemory.online/
curl -sS -o /dev/null -w 'session %{http_code}\n' https://www.spatialmemory.online/api/auth/get-session
```

## 如何解读发布耗时

| 运行 | Linux 镜像构建 | 传输与切换 | 整个 deploy 任务 |
| --- | ---: | ---: | ---: |
| [2026-12-03 SSH 发布](https://github.com/WangZhewei1027/spatial-memory/actions/runs/47066002225) | 3 分 00 秒 | 9 分 00 秒 | 12 分 23 秒 |
| [2026-12-21 首次 OSS 发布](https://github.com/WangZhewei1027/spatial-memory/actions/runs/50756301246) | 3 分 16 秒 | 1 分 45 秒 | 5 分 45 秒 |
| [2026-12-23 Web 整理与林路发布](https://github.com/WangZhewei1027/spatial-memory/actions/runs/51283463077) | 4 分 29 秒 | 1 分 54 秒 | 7 分 04 秒 |

首次 OSS 发布从触发到完成共 **10 分 01 秒**，包含排队和前置质量检查。表中 `deploy` 任务在质量检查之后开始。12 月 23 日的发布从触发到完成共 11 分 33 秒，其中质量检查 4 分 16 秒。前两次发布的传输与切换相差 7 分 15 秒，耗时缩短约 **81%**。两次的代码和网络条件不同，单次对比只能说明当次效果。

在 Actions 运行摘要中展开 **OCI transfer**，按下面的方式读数。

| 字段 | 首次结果 | 如何判断 |
| --- | --- | --- |
| `Reused` | 1 / 23 | 上次手工组装的镜像与本次分层不同，只匹配到一个 2 字节的 blob。命中数量和节省字节数可能相差很大 |
| `OCI bytes` / `OSS bytes` | 465,505,892 / 465,530,880 字节 | 前者是 OCI 目录大小，后者是传输包大小。首次接近全量，tar 开销使传输包略大，约 444 MiB，分 56 片 |
| `Prepare` / `upload` / `download and verify` / `Rollout` | 3 / 18 / 54 / 16 秒 | 下载阶段包括校验和镜像导入。整步另有 SSH 准备、配置分发和清理耗时 |

本次 BuildKit 有 5 个步骤命中缓存。上线后用**同一份镜像清单**做只读复查，23 个 blob 全部能从主机提取并通过校验，提取耗时 35.3 秒。复查没有再次发布。新提交能复用多少数据，要看新旧摘要的实际交集。

下次排查速度时，先看耗时增加在哪一步。构建慢就检查 `CACHED` 和依赖清单变动。上传慢时对照 `OSS bytes` 和 `upload`，区分数据增多与传输变慢。`OSS bytes` 很小但 `Prepare` 较长时，检查服务器提取缓存的磁盘开销。`Rollout` 较长时，查看两个应用容器的健康检查记录。

## 排查与回退

先看失败步骤，再核对运行中的镜像。Actions 标红时，线上可能仍是旧版，也可能已经完成切换。

| 失败位置 | 对现网的影响与处理 |
| --- | --- |
| 质量检查、镜像构建或生产库检查 | 尚未切换。检查具体测试、镜像内渲染日志或缺失迁移。生产库按[迁移手册](content-model-migration-runbook.md)处理后再发布 |
| 配置 SSH 或签发链接 | 核实主机公钥、SSH 访问、服务器 `.env`、本地 `latest` 镜像及 OSS 权限。签名失败时同时检查分片数量是否超过 128 |
| 上传、下载、摘要校验或镜像导入 | 正常情况下旧容器仍在运行。检查 GitHub 到 OSS 的公网链路、服务器内网访问和磁盘余量。分片、拼接包、完整目录和导入层会临时共存。校验失败时保留校验步骤，重新生成传输包 |
| Compose 切换、Caddy 重载或运行镜像 ID 核对 | `host.sh` 在切换前保存旧配置和旧应用镜像 ID。受保护步骤报错时尝试恢复配置、重新标记旧镜像并启动 Compose。查看 `Restoring previous Compose files and image` 后的日志，再检查实际版本和健康状态 |
| 公网 `Smoke test` | 这一步在自动回退范围之外。先检查运行镜像、容器健康、Caddy、DNS 和 TLS。若确认新版有问题，核对旧版本能否读取现有数据库，再通过受审查的回退提交重新发布 |
| 清理警告或工作流被强制终止 | 比对本次运行标识对应的 OSS 前缀与服务器 `/opt/spatial-memory/.deploy-<运行标识>/` 目录。确认该尝试结束后再处理残留。签名过期不会删除对象，`db/` 的备份过期规则也不覆盖发布目录 |

自动回退只处理应用镜像和相关配置。发布目录中的旧配置会随正常清理删除，不能当作长期备份。数据库、用户上传的媒体以及外部服务的状态需要分别核对。
