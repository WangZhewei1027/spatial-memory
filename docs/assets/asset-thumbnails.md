# 视频与模型缩略图

主文件登记为 `primary`，静态封面登记为同一素材的 `thumbnail`。两者共用 OSS、团队内去重、上传回执、对象锁与文件保留协议。Web 和 CLI 都只需提交主回执。

- 视频继续由 FFmpeg 在上传时截帧，最长边 512px。视频和旧版本已配对的模型回执在保存时一次提交主文件和封面。
- 模型上传只校验 5 MiB 上限、glTF 2.0 结构、几何预算和内嵌依赖，按原始字节去重、写入 OSS 并返回回执。只有素材保存成功，工作进程才看得到任务。替换模型时会移除旧封面，等待期间主文件可用。新建副本有封面则复用，缺封面的受管模型单独排队。
- `model-thumbnail` 每次领取一条任务，读取受管主文件，用隔离的 Chromium 和 Three.js 生成 512 × 512 PNG。配置 `MODEL_THUMBNAIL_URL` 和 `MODEL_THUMBNAIL_TOKEN` 后，这一步改由[函数计算](../ops/production-deployment.md#模型封面渲染)执行，两项都留空时在容器内执行，代码与画面相同。渲染使用本地 Draco、Meshopt 解码器、固定相机、灯光与软件 WebGL，限时 90 秒。浏览器只读取允许的模块和本次模型，不访问外部资源。写回前重新核对团队、素材状态、任务、主文件和已有封面，写入时递增乐观锁，记录审计并删除任务。素材库会在近期模型缺图时限次刷新。

## 运行与发布

先按迁移流程应用 `20261104000000_upload_thumbnails.sql` 与 `20261221000000_model_thumbnail_jobs.sql`。新表不扫描历史模型。生产与 Web 共用镜像，独立容器限制为 1 CPU、640 MiB 内存和 3 个数据库连接，无对外端口。构建时执行离线渲染测试。可在服务器用 `docker compose logs --tail 30 model-thumbnail` 查看运行记录，使用函数时其中包含函数返回的失败原因。

本地先执行 `npx playwright-core install --with-deps --only-shell chromium`，macOS 可省略 `--with-deps`。使用开发环境的数据库和 OSS 配置启动工作进程。

```bash
node --env-file=.env.local --import tsx --conditions react-server scripts/model-thumbnail-worker.ts
```

空闲时每 5 秒查询一次。领取后租约为 10 分钟，进程退出后任务可在租约过期时重领。处理失败后分别等待 30 秒和 120 秒，最多尝试 3 次。失败记录保留在表内，原模型仍可使用。最近一次领取后的 `lease_expired` 仅在租约到期后表示进程未完成。归档期间暂停领取，外部链接不入队。可查询已耗尽尝试次数的任务，排除源文件或存储故障后重新上传主文件，或用下方脚本定向补图。

```sql
select asset_id, last_error, available_at from model_thumbnail_job
where attempts >= 3 and available_at <= now();
```

## 历史素材补全

补全脚本默认只读取数据库并输出缺少缩略图的素材。它不读取 `.env.local`，必须显式指定环境文件或提供环境变量：

```bash
node --import tsx --conditions react-server scripts/backfill-asset-thumbnails.ts --env-file .env.local
node --import tsx --conditions react-server scripts/backfill-asset-thumbnails.ts --env-file .env.local --limit 10 --apply
```

可用 `--asset-id UUID` 或 `--organization-id UUID` 限定范围。省略 `--limit` 会处理所有匹配项。生产执行前按[生产部署说明](../ops/production-deployment.md)核对目标数据库、备份和依赖；本脚本不会部署应用或迁移数据库。

模型封面使用固定浅灰 `#F5F6F8` 背景。调整截图背景或灯光后，已有 PNG 不会随代码发布自动变化；使用 `--regenerate-models` 预览需要重绘的模型封面，加 `--apply` 执行。此模式通过生成记录或配对的上传回执识别系统封面。提交前会核对主文件与旧封面，成功后返回新旧存储键，便于核验和恢复。生成图片与现有图片相同时会跳过更新。

执行按素材逐个进行，避免同时启动大量渲染任务。成功项不会在下次重复处理；失败或跳过项仍可重试。每条输出包含素材 ID、类型、状态和结果，末尾包含 `updated` / `skipped` / `failed` 计数。执行模式存在跳过或失败项时退出码为 2，启动失败为 1，全部完成为 0。

提交缩略图前，脚本按组织、素材、对象的顺序加锁，再次检查主文件标识和现有缩略图。若处理期间有人替换主文件、删除素材或已经补齐图片，本次结果会跳过；不会覆盖他人的更新。成功只新增 `thumbnail`、递增素材乐观锁并记录 `asset.thumbnail.backfill` 审计，不修改主文件、payload、名称、归档状态或投放。审计明确标记为维护任务，不声称由上传回执对应的团队成员发起。未使用的上传回执会过期并交给统一保留层回收。

已归档的素材也能补充派生图片，其归档状态保持不变；已归档团队仍保持只读并明确跳过。脚本仅自动读取受管 OSS 文件，对外部 URL、主文件缺失、无团队写入成员、超出当前大小边界的历史文件输出明确原因。外部资源应先导入受管存储后再重试。文件读取或渲染失败不会保存占位图作为成功结果。

## 2026-11-04 历史补全记录

生产库原有 143 个模型、5 个视频均无缩略图。本次成功补全 **137 个模型、5 个视频**。逐项核对原始资源清单、payload、归档状态均未改变；成功素材仅增加图片资源和一次乐观锁版本，缩略图对象已核对存在。重新执行只读扫描仅剩以下 6 条异常素材，不会重复处理成功项。

| 素材 | 原因与处理 |
| --- | --- |
| [3956991d…](https://www.spatialmemory.online/manage/assets/3956991d-5135-47ea-a5f0-554f64d87346) | 实际字节为 AppleDouble 元数据，不是模型；需替换为原始 GLB。 |
| [63ae4e4c…](https://www.spatialmemory.online/manage/assets/63ae4e4c-fd18-4ea3-9b68-4978e1346a41) | 同上。 |
| [be461fbd…](https://www.spatialmemory.online/manage/assets/be461fbd-060c-4405-859e-15be071b8078) | 同上。 |
| [e3992438…](https://www.spatialmemory.online/manage/assets/e3992438-dc1f-414e-9a8d-3f52afbe157a) | 同上。 |
| [faa8ce66…](https://www.spatialmemory.online/manage/assets/faa8ce66-0d5f-41df-a405-5aae901a49bf) | 同上。 |
| [c11a2990…](https://www.spatialmemory.online/manage/assets/c11a2990-3faa-493d-9900-6534b64498c2) | 实际是 glTF JSON，引用 `scene.bin` 与两份纹理；这些文件在对应 OSS 路径不存在。需重新导出含几何和纹理的 GLB。 |

补全前完整备份位于本机忽略目录 `.local-db-backups/thumbnail-backfill-20261104/`，含 `before.dump`、原始素材快照、执行结果和核对记录；备份已恢复到隔离数据库并验证新增回执迁移不改变素材内容。历史补全完成后，生产已应用 `20261104000000_upload_thumbnails.sql`；素材、资源、场景、投放及既有回执的数据指纹保持一致。发布前的最新完整备份与核对记录位于 `.local-db-backups/release-20261104-thumbnails/`。新上传的自动生成由包含 Chromium 的 Web 镜像提供。
