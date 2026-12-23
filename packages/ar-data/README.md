# @spatial-memory/ar-data

后端请求和它们填充的状态，由微信小程序、手机网页和 iOS 共用。不依赖 Three，AR 以外的页面可以单独加载。设计决定见 [`docs/adr/0004-shared-ar-runtime.md`](../../docs/adr/0004-shared-ar-runtime.md) 和 [`docs/adr/0005-activity-kinds.md`](../../docs/adr/0005-activity-kinds.md)。

| 文件 | 内容 |
| --- | --- |
| `platform.ts` | 宿主要提供的能力：请求、存储、一次定位读数 |
| `backend.ts` | `createBackend(host)`：公开接口的请求、扫码参数与历史记录、场景定位 |
| `errors.ts` | `createErrorReporter(host)`：去重、限量后上报到 `/api/errors` |
| `map-config.ts` | 地图设置的校验 |
| `activities/state.ts` | 活动、点位的类型，距离和范围判断，匿名参与者标识 |
| `activities/kinds.ts` | 一种活动的共用规则（类型、列表参数、配置和点位的校验）与查表 |
| `activities/discovery.ts` | `createActivityDiscovery(host)`：请求活动列表，跳过并上报未知类型，按序号丢弃迟到的回答 |
| `danmaku/`、`shop/`、`forest/` | 各活动自己的规则。林路另有快照解析、地图与列表的视图数据、定位、参与者标识和访问记录 |

## 约定

- 不使用 `wx`、`window`、`document`、`fetch` 等平台对象（ESLint 检查）。有状态的模块是工厂函数，宿主传入平台能力和相邻模块。
- `activities/`、`backend.ts`、`errors.ts` 等通用文件不出现任何一种活动的名字（`scripts/test-ar-data.ts` 检查）。
- `index.ts` 按模块导出命名空间，供小程序整包打包；从源码打包的一端按路径引用需要的模块。
- 小程序在原路径保留薄文件（如 `utils/backend.ts`、`activities/discovery.ts`），把这些工厂接到微信的请求和存储上。

## 修改之后

```bash
npm run check:fast                # 本仓库：类型、lint、单元测试（含 scripts/test-ar-data.ts）
```

提交后在小程序仓库运行 `npm run sync:shared` 和 `npm test`。
