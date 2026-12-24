# Spatial Memory 文档索引

本地启动见[项目 README](../README.md)。开发前可查阅[仓库指南](../AGENTS.md)、[工程规范](../CODING_STANDARDS.md)和[领域术语表](../GLOSSARY.md)。测试选择、Git hooks 与 CI 见[贡献指南](../CONTRIBUTING.md)。

## 平台基础 · `platform/`

- [项目名称](platform/project-identity.md) 说明仓库、包、CLI 的命名和既有部署标识。
- [数据层与认证](platform/data-layer.md) 涵盖数据库访问、会话、存储适配和 [CLI 浏览器授权](platform/data-layer.md#cli-browser-sign-in)。
- [权限体系](platform/permissions.md) 列出角色能力、归档与邀请规则。

## 团队工作台与地图 · `workbench/`

- 查页面入口、团队上下文和数据流，见[团队工作台与地图合集](workbench/team-workbench.md)。查内容 API、DTO、并发控制和事务，见[后端契约](workbench/team-workbench-backend-contract.md)。
- [地图交互](workbench/map-asset-interaction.md) 说明如何选中投放、收发 Cesium 消息和保存拖动结果。
- [匹配点与图像识别](workbench/anchor-matching.md) 说明如何按位置筛选参考图，以及设备匹配后如何读取内容。
- [林路](workbench/forest.md) 记录 AR 平面种植、记忆树、印记与参与接口。

## 素材与文件 · `assets/`

- [上传与编辑](assets/asset-pipeline.md) 涵盖预处理、上传回执和素材编辑。[文件生命周期](assets/asset-storage-lifecycle.md) 说明文件复用、租约、保留与回收。
- [视频与模型缩略图](assets/asset-thumbnails.md) 介绍服务端生成与历史补全。[3D 模型预览](assets/3d-model-preview.md) 介绍预览组件与资源加载。

## 场景与播放 · `scenes/`

- [场景文档与播放协议](scenes/scene-asset.md) 说明场景结构、保存行为与验证方法。编辑器交互见[设计说明](../app/manage/scenes/DESIGN.md)。
- [场景 VPS 地图](scenes/scene-vps.md) 说明如何上传视频生成地图或上传本机建好的地图、调整位置和比例、对照点云摆放素材和扫码定位。
- [本地 Agent 编排](scenes/scene-agent.md) 介绍通过 CLI 导入素材、编排草稿、截图与保存的流程。
- [DeepSeek Harness 接入方案](scenes/dsh-integration.md) 记录浏览器端集成设计、版本基线与升级流程。**该方案尚未实施。**

共享包按职责分为[协议与校验](../packages/scene-authoring/README.md)、[播放与采样](../packages/scene-core/README.md)、[灯光与渲染设置](../packages/scene-lighting/README.md)和[本地截图与素材探测](../packages/scene-renderer/README.md)。

## 小程序接口 · `miniapp/`

- [小程序 API](miniapp/miniapp-api.md) 定义匿名读取、内容发现与播放接口。
- [微信二维码](miniapp/wechat-qr-code.md) 说明入口参数、环境切换与缓存。[文字素材样式](miniapp/text-asset-miniapp-style.md) 说明团队配置如何影响小程序展示。

## 界面开发 · `ui/`

- [设计系统](ui/design-system.md) 定义主题、排版与组件规则。[UI 分层](ui/architecture.md) 划分组件、业务功能和页面职责。
- [国际化](ui/i18n-guide.md) 介绍中英文文案管理与语言切换。

## 运维与迁移 · `ops/`

- [线上部署](ops/production-deployment.md) 记录生产版本、服务关系、资源分配、备份与巡检。数据库管理见 [pgAdmin](ops/pgadmin.md)，登录中转见 [Google 中转部署](ops/google-auth-relay.md)。
- [Web 部署流程与原理](ops/web-deployment.md) 说明 GitHub Actions 如何构建镜像、通过 OSS 传输缺失数据、校验上线，以及如何定位失败和回退。
- [内容模型迁移](ops/content-model-migration-runbook.md) 说明数据库升级、数据保留、审核与回滚。
- [活动迁移](ops/activity-migration-runbook.md) 说明店铺多点活动、历史文字审核、备份副本演练与配套发布。

## 架构决策 · `adr/`

- [0001 活动独立于素材](adr/0001-independent-activities.md) 记录活动、地图投放与参与记录的关系。按后续修订，一个活动在同一时间最多关联一个地图合集。
- [0004 AR 与渲染逻辑放在共享包](adr/0004-shared-ar-runtime.md) 规定逻辑和 Three.js 渲染写在 `packages/`，小程序、手机网页和 iOS 共用；界面分端维护。
- [0005 每种活动是一个独立模块](adr/0005-activity-kinds.md) 规定服务端、管理后台和小程序各用一张表登记活动，通用代码按类型查表。新增一种活动的步骤也在其中。
- [0002 识别目标自带唯一坐标](adr/0002-recognition-target-locations.md) 确定坐标归属。其中的地图关联规则已由 [0003 内容直接挂载团队识别目标](adr/0003-mount-team-recognition-targets.md) 取代。

## Agent 工作流 · `agents/`

- [GitHub Issues](agents/issue-tracker.md) 和[分流标签](agents/triage-labels.md) 说明需求、规格与实现任务的管理方式。
- [领域文档](agents/domain.md) 说明如何维护术语表和架构决策。

## 历史记录 · `history/`

[生产身份迁移](history/spatial-memory-migration.md) 保留 2026-11-01 的切换证据和恢复材料。[Web 发布历史](history/web-releases.md) 按日期记录镜像、CI 和部署验收结果。这些记录只反映当时的环境，发布前请按现行部署手册重新核对。

历史 SQL 注释保留了旧路径，对应文档现位于[内容模型迁移](ops/content-model-migration-runbook.md)、[工作台后端契约](workbench/team-workbench-backend-contract.md)和[匹配点与图像识别](workbench/anchor-matching.md)。
