# DeepSeek Harness 接入方案

目标：DeepSeek Harness（dsh）直接运行在用户浏览器里，嵌入当前 Web 管理后台。右侧面板使用我们自己的 UI，agent 通过语义工具直接操作当前页面。第一版只覆盖场景编辑器；agent 的改动进入编辑器同一份撤销历史，保存仍由用户点击。

本文是方案与版本基线，尚未实现。实现落地后，以 Web 仓库源码为准，本文只保留版本基线、原型结论和升级流程。

## 版本基线

| 项 | 值 |
| --- | --- |
| 上游参考克隆 | 工作区 `deepseek-harness/`，`master` @ `fcc0ad4621`（2026-11-04） |
| CLI 与组合包 | `@deepseek-ai/dsh@0.2.2-rc.1` |
| 浏览器运行时 | `@deepseek-ai/dsh-experimental-webworker-runtime@0.2.2-rc.1` |
| 镜像打包器 | `@deepseek-ai/dsh-experimental-webworker-packer@0.2.2-rc.1` |
| Node 要求 | dsh `>=24.9`；Web 仓库需从 Node 22 升级 |

- 所有 `@deepseek-ai/*` 依赖都写精确版本。两个 webworker 包的 npm `latest` 标签停在 `0.1.6-alpha.1`，`@deepseek-ai/dsh-sdk-client` 的 `latest` 停在 `0.0.1-rc.1`，不写版本会装到旧包。
- 浏览器运行时属于 dsh 的 experimental 组，上游明确不提供产品支持承诺，整个 dsh 的 API 也处于 pre-stable 阶段。这是本方案最大的风险，所以第一步是原型验证。
- `deepseek-harness/` 只作阅读和对照用，不在里面改代码、不从它构建部署产物。

## 总体结构

```
浏览器标签页
├─ 页面主线程
│   ├─ AgentPanel：自定义 React 聊天面板（右侧）
│   └─ EditorBridge：执行页面工具（inspect / apply / select …）
│          ▲  桥接通道：会话、事件流、审批、工具调用
│          ▼
└─ Dedicated Worker：dsh-experimental-webworker-runtime
    ├─ VFS 镜像：构建期由 webworker-packer 生成，作为静态资源托管
    ├─ 精简组合：agent 核心、DeepSeek 适配器、会话日志，不含 shell 和文件工具
    └─ @spatial-memory/dsh-bridge 插件：注册页面工具，并向 AgentPanel 提供会话 API
           │ 同源 fetch（自动带登录 Cookie）
           ▼
Next.js  /api/agent/llm/*：校验登录、团队权限和配额，注入 DEEPSEEK_API_KEY，流式转发到 api.deepseek.com
```

### 为什么这样分

- **agent 和工具都在浏览器里。** 未保存草稿、撤销历史、选择和播放头只存在于页面中。工具调用不经过服务器，直接改当前文档；每次 `scene_apply` 走 `useSceneDocument` 的 `commit()`，算一个撤销步骤，用户可以直接 ⌘Z。需要读写服务端数据时，页面使用用户自己的登录态，agent 的权限等于用户权限。
- **服务端只剩一个无状态的模型代理。** 不需要常驻 agent 进程、WebSocket 网关、新的 compose 服务或 Caddy 路由。DeepSeek 适配器支持 `baseURL`（或 `$DEEPSEEK_BASE_URL`），把它指向同源的 `/api/agent/llm` 即可。
- **API key 不进浏览器。** 实测 `api.deepseek.com` 的 CORS 会反射任意来源，浏览器技术上可以直连，但这意味着把 key 交给用户，所以必须经过代理。
- **UI 完全自定义。** 不嵌入 dsh 自带的 Web GUI（那是本机编码工作台，有工作区目录、文件、终端），也不依赖它内部的 GUI 线协议。AgentPanel 只认我们自己的桥插件提供的小协议，dsh 升级时需要对照修改的范围集中在桥插件里。
- **工具复用 `scene-authoring` 的操作契约。** CLI 的 `scenes apply` 用的就是这套契约；编辑器里的 `scene-clipboard.ts` 也已经在浏览器中调用 `@/packages/scene-authoring` 的 `apply`。

## 浏览器内的 dsh

### 启动

页面在打开 agent 面板时才创建 Worker，不影响编辑器首屏：

```ts
import { connectWorkerHost } from "@deepseek-ai/dsh-experimental-webworker-runtime/client";
const worker = new Worker(new URL("@deepseek-ai/dsh-experimental-webworker-runtime/worker", import.meta.url), { type: "module", name: "dsh-host" });
await connectWorkerHost(worker, { image: "/dsh/<内容哈希>/vfs-image.tar.gz" });
```

- 上游预览用 Vite 的 `?worker` 加载；我们用 Next（webpack）的 `new Worker(new URL(...))` 写法，需要在原型里确认能打包。
- 运行时不需要跨源隔离（不依赖 `SharedArrayBuffer`），现有响应头不用改。

### 镜像与组合

- 构建脚本调用 packer 的库 API `packVfsImage`。packer 的 CLI 必须位于 dsh 检出目录内，库 API 则可以直接用 npm 安装的包。产物放在 `public/dsh/<内容哈希>/`，长缓存。
- 组合以 `sdk-minimal` 为基础，通过 `homePatch` 去掉不需要的条目：`sdk-app-startup`、`sdk-jsonrpc-server`（Worker 里没有 stdio）、`persistent-bash`、`persistent-pwsh`、`terminal-bash`、`terminal-pwsh`、`pty`、`subprocess`、`tool-fs`、`tool-working-directory`。然后插入 `@spatial-memory/dsh-bridge`，并把 `llm-deepseek` 的 `baseURL` 设为同源代理。这些条目 id 取自 0.2.2-rc.1，去掉之后是否会破坏依赖关系，需要在原型中验证。
- 用 `DSH_SYSTEM_PROMPT` 或桥插件的提示词，替换默认的"软件工程师"人设：说明单位（米、弧度、秒），要求先 `scene_inspect` 再 `scene_apply`，并且不能代替用户保存。

### 桥插件 `@spatial-memory/dsh-bridge`

放在 Web 仓库的 `packages/dsh-bridge/`，与 `scene-authoring` 并列。按 dsh 函数插件的形式导出 `name` / `inject` / `Config` / `apply`，构建成 ESM 后交给 packer 打进镜像。它负责两件事：

1. **页面工具。** 用 `ctx.tools.register(defineTool(...))` 注册工具，执行时把调用发给页面的 `EditorBridge` 并等待结果。页面切换时注册或注销对应的工具。
2. **会话 API。** 向 AgentPanel 提供：新建会话、发送消息、订阅会话事件、回答审批和提问。

页面和 Worker 之间的通道需要在原型里选定，有两个候选：

- **首选：在 Worker 内的 Web Host 上注册 HTTP 路由。** 页面通过运行时 `client` 提供的 fetch 式隧道调用这些路由，用的是上游有文档的接口，代价是组合里要保留 Web Host。
- **备选：`BroadcastChannel`。** 通道名由页面生成，经 Worker 名称传入。组合更轻，但要确认运行时不依赖固定的 Worker 名称。

### 第一版工具（场景编辑器页）

| 工具 | 行为 |
| --- | --- |
| `scene_inspect` | 对当前文档执行 `authoring.inspect`，并附上选择、播放头、只读和未保存状态 |
| `scene_apply` | 参数为 `Operation[]`，与 CLI 的 `scenes apply` 同一契约；整批作为一个撤销步骤提交；失败时文档不变，返回诊断信息 |
| `scene_sample` | 返回指定时刻的 `authoring.sample` 结果 |
| `scene_select` / `scene_seek` | 设置选择和播放头，不进入撤销历史 |
| `assets_search` | 调用现有团队素材 API，返回 assetId、类型、时长和动画片段 |
| `scene_screenshot` | 截取视口或虚拟相机画面；仅在所选模型支持图片输入时开放 |

第一版不给模型保存、导入素材和删除场景的工具。以后要加时走 dsh 审批，由 AgentPanel 弹出确认卡片。

## 模型代理 `/api/agent/llm/*`

- 只放行已登录、当前团队成员、并对所在场景有 `can_edit` 的用户。
- 模型和请求参数使用白名单，`max_tokens` 设上限，按用户和团队计量配额并记录用量。浏览器里的 agent 可以构造任意请求，所以不能让代理变成免费的 DeepSeek 转发口。
- 流式响应原样转发，并且不缓存。

## 已知限制

- **会话历史只活在当前标签页。** Worker 的 VFS 在内存里，刷新后会丢失。要持久化时，由桥插件把会话日志存进 OPFS 或 IndexedDB，下次启动时作为 overlay 挂回去。
- **镜像大小和冷启动时间未知。** 要在原型里测量；目标是首次打开面板在几秒内可用。
- **每个标签页各起一个 Worker。** 在同一用户的多个标签页之间，会话互不相通。

## 实施顺序

1. **升级 Node 24。** Web 仓库的 `Dockerfile`（3 个阶段的 `node:22-bookworm-slim`）、`package.json` 的 `engines`、`.nvmrc` 一起改，单独提交，并跑通 `npm run check`。CLI 仓库要求 Node 22+，不受影响。
2. **原型。** 用最小组合加只有一个 echo 工具的桥插件打出镜像，在 Next 页面里启动 Worker。确认四件事：webpack 能打包 Worker；去掉条目后组合能正常启动；页面和 Worker 之间的通道往返正常；镜像大小和冷启动时间可以接受。
3. **模型代理。** 实现鉴权、白名单和配额。
4. **编辑器桥和面板。** 实现 `EditorBridge` 的 `scene_inspect` 和 `scene_apply`，以及 AgentPanel（文本流、工具卡、审批卡）。
5. **完善与扩展。** 会话持久化、截图、素材搜索；再扩展到素材库和地图合集页面。

原型如果失败（运行时与组合不兼容，或者镜像太大、启动太慢），就退回服务端方案：升级 Node 24 后，在服务端用 `dsh-sdk-client` 启动 dsh，工具仍在浏览器执行，只是改为经服务器中转。

## 升级流程

1. 在 `deepseek-harness/` 执行 `git pull --ff-only`，记下新的提交和 `apps/cli/package.json` 中的版本。
2. 阅读跨过的每个 `docs/upgrade-guide/v<版本>`。
3. 对照接入依赖的部分：`git diff <旧提交>..<新提交> -- packages/experimental/webworker-runtime packages/experimental/webworker-packer packages/bundle/sdk-minimal packages/core/tools packages/llm/llm-deepseek-api-key`。重点看 Worker 加载方式、packer 库 API、组合条目 id、`defineTool` 和会话事件字段，以及 Node 版本要求。
4. 在 Web 仓库里把全部 `@deepseek-ai/*` 依赖改成同一个新的精确版本，重新打镜像，然后运行浏览器端到端测试：启动 Worker、调用 echo 工具、用真实 key 完成一轮 `scene_apply`。
5. 更新本文的"版本基线"表。

## 待决定

- 默认模型（`deepseek-v4-flash` 或更强的模型）、费用由谁承担、每个用户的配额。
- 是否允许 agent 在审批后保存场景或导入素材。
- 会话历史是否需要跨刷新保留，或者跨设备同步（后者需要服务端存储）。
