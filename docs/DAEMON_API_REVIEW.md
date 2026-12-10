# daemon HTTP API 梳理与收敛方案

- 状态：已实现（v0.4.0）；旧 `/api/*` 已移除，不做兼容
- 范围：daemon HTTP 接口与前端调用，不含 MCP / ACP 协议本身
- 目标：资源命名一致、返回/错误一致、减少同义端点、保留现有行为

## 1. 结论

当前接口功能基本完备，但属于“按功能逐步追加”的形态：

- 资源、动作、RPC 三种风格混用；
- 列表返回结构、错误结构不统一；
- 工具目录拆成三个入口；
- 项目列表返回完整文档，项目变多后会变重；
- Agent 对话使用动作子路径（`prompt`、`prepare`、`model`），本质是 RPC。

已收敛到 **HTTP 资源 + 显式子资源动作**，所有业务接口统一 `/api/v1`；成功统一 `{data,meta?}`，失败统一 `{error:{code,message,details}}`。前后端同版本发布，不保留旧 API。

## 2. 当前主要问题

### 2.1 返回结构不统一

- `GET /api/projects` → `{ projects }`
- `GET /api/projects/:id` → `{ project }`
- `GET /api/tools` → `{ results }`
- `GET /api/tools/detail` → `{ detail, skeleton }`
- `GET /api/projects/:id/assets/integrity` → 直接返回 `{ total, missing, orphans }`
- `GET /api/projects/:id/layout-check` → 直接返回 `{ ok, total, groups, issues }`
- 错误有时是 `{ error: "not_found" }`，有时带 `message`。

### 2.2 同义/重叠端点

| 当前 | 问题 |
| --- | --- |
| `/api/tools` | 搜索工具 |
| `/api/tools/catalog` | 完整工具目录 |
| `/api/tools/detail` | inspect 单个工具 |
| `/api/projects/:id/assets/integrity` | 诊断，但挂在 assets 下 |
| `/api/projects/:id/layout-check` | 诊断，但作为顶层动作 |
| `/health` 与 `/api/meta` | 都返回版本/root，职责部分重叠 |

### 2.3 列表接口过重

`GET /api/projects` 返回所有项目的完整 `canvas.json` 文档。当前项目少、文档小，所以还能用；项目/节点增多后会造成：

- 首屏响应大；
- 列表页不需要的节点/连接/聊天数据；
- 破坏列表页的缓存粒度。

建议列表默认返回摘要，单项目再取完整文档。

### 2.4 Agent 接口偏 RPC

```
/api/projects/:id/agent/conversations/:cid/prompt
/api/projects/:id/agent/conversations/:cid/prepare
/api/projects/:id/agent/conversations/:cid/model
/api/projects/:id/agent/conversations/:cid/cancel
```

动作子路径本身不是问题，但需要统一：

- 方法语义（POST 表示产生副作用）；
- 错误结构；
- `turnId` / `conversation` 返回形态；
- 与普通会话资源的关系。

## 3. 建议的目标路由

以下为 `/api/v1` 目标形态；旧路径继续保留，作为兼容别名。

### 3.1 基础

| 目标 | 方法 | 说明 |
| --- | --- | --- |
| `/health` | GET | 只做存活检查，不带版本前缀 |
| `/api/v1/meta` | GET | 版本、目录、能力 |
| `/api/v1/settings` | GET/PUT | UI 偏好 |

### 3.2 项目

| 目标 | 方法 | 说明 |
| --- | --- | --- |
| `/api/v1/projects` | GET | 摘要列表，支持 `limit/cursor` |
| `/api/v1/projects/:id` | GET/PUT/DELETE | 单项目完整文档 |
| `/api/v1/projects/:id/ops` | POST | 应用 op，支持 `expectRev`、`idempotencyKey` |
| `/api/v1/projects/:id/ops` | GET | 按 `sinceRev`/`limit` 取 op 日志 |
| `/api/v1/projects/:id/assets` | POST | 上传资产 |
| `/api/v1/projects/:id/assets/:hash` | GET | 读取资产，支持 Range |
| `/api/v1/projects/:id/assets/gc` | POST | 清理孤儿资产 |
| `/api/v1/projects/:id/diagnostics/assets` | GET | 资产完整性 |
| `/api/v1/projects/:id/diagnostics/layout` | GET | 布局检查 |
| `/api/v1/projects/:id/snapshots` | GET/POST | 快照列表/创建 |
| `/api/v1/projects/:id/snapshots/:snap` | DELETE | 删除快照 |
| `/api/v1/projects/:id/snapshots/:snap/restore` | POST | 回滚 |
| `/api/v1/projects/:id/agent/viewport` | POST | Agent 临时视口，不落盘 |

### 3.3 回收站

| 目标 | 方法 |
| --- | --- |
| `/api/v1/trash` | GET |
| `/api/v1/trash/:trashId/restore` | POST |
| `/api/v1/trash/:trashId` | DELETE |

### 3.4 工具目录

| 目标 | 方法 | 说明 |
| --- | --- | --- |
| `/api/v1/tools?q=&includeUnavailable=` | GET | 搜索工具 |
| `/api/v1/catalog` | GET | 完整目录，`?refresh=1` 强制刷新 |
| `/api/v1/tools/inspect?provider=&endpoint=` | GET | 单个工具 schema |

说明：不建议把 `provider`/`endpoint` 直接放 path，因为 endpoint 本身含 `/`，需要额外编码；inspect 用 query 更稳。

### 3.5 运行与审批

| 目标 | 方法 | 说明 |
| --- | --- | --- |
| `/api/v1/runs` | GET/POST | 列表/创建 |
| `/api/v1/runs/:id` | GET/DELETE | 详情/移除记录 |
| `/api/v1/runs/:id/retry` | POST | 重试 |
| `/api/v1/runs/:id/cancel` | POST | 取消 |
| `/api/v1/approvals` | GET/POST | 列表/创建审批 |
| `/api/v1/approvals/:id` | GET | 详情 |
| `/api/v1/approvals/:id/decision` | POST | 允许/拒绝 |
| `/api/v1/video-edits` | POST | 创建片段任务 |
| `/api/v1/video-edits/:id` | GET | 查询 |
| `/api/v1/video-edits/:id/cancel` | POST | 取消 |

`video-edits` 暂时保持独立资源，不并入 `runs`：它有独立状态机（probing/extracting/uploading/assembling）。

### 3.6 Agent

| 目标 | 方法 | 说明 |
| --- | --- | --- |
| `/api/v1/agent/status` | GET | 全局 Agent 状态 |
| `/api/v1/agent/permissions` | GET | 权限状态 |
| `/api/v1/projects/:id/agent/close` | POST | 关闭项目 Agent |
| `/api/v1/projects/:id/agent/conversations` | GET/POST | 对话列表/创建 |
| `/api/v1/projects/:id/agent/conversations/:cid` | DELETE/PATCH | 删除/重命名 |
| `/api/v1/projects/:id/agent/conversations/:cid/transcript` | GET | 转写 |
| `/api/v1/projects/:id/agent/conversations/:cid/messages` | POST | 发送 prompt |
| `/api/v1/projects/:id/agent/conversations/:cid/cancel` | POST | 取消当前 turn |
| `/api/v1/projects/:id/agent/conversations/:cid/model` | POST | 修改模型 |
| `/api/v1/projects/:id/agent/conversations/:cid/prepare` | POST | 准备连接 |

### 3.7 事件

| 目标 | 方法 |
| --- | --- |
| `/api/v1/events` | GET SSE |

## 4. 统一约定

### 4.1 成功响应

推荐 v1 使用统一包层：

```json
{
  "data": {},
  "meta": { "rev": 12, "cached": false }
}
```

- 列表：`data: { items: [], nextCursor: null }`
- 详情：`data: {}`
- 动作：`data: { ok: true }`
- 保留 HTTP 状态码语义：200/201/204/400/403/404/409/422/502。

### 4.2 错误响应

```json
{
  "error": {
    "code": "rev_conflict",
    "message": "rev 已变化",
    "details": { "rev": 12, "changedScope": "document" }
  }
}
```

- `code` 稳定，前端按 code 分支；
- `message` 可本地化，仅用于展示；
- `details` 放结构化信息。

### 4.3 写操作

- `POST /projects/:id/ops`：`expectRev`、`idempotencyKey`、`retryOnConflict`；
- `POST /runs`、`POST /video-edits`、`POST /approvals`：统一支持 `idempotencyKey`；
- 冲突统一 409，不只返回字符串；
- 需要浏览器确认的动作继续保留 `isBrowserRequest` 校验（审批、回滚、回收站）。

### 4.4 列表

- 默认 `limit=50`，最大 500；
- `cursor` 或 `sinceRev`，不用 offset 翻页；
- 项目列表默认摘要（id/title/updatedAt/rev/nodeCount），完整文档走详情。

## 5. 迁移顺序

### Phase 1：契约与别名

- 新增 `/api/v1` 路由，内部复用现有 handler；
- 旧路由继续可用；
- 新增统一错误 helper，但旧路由先不改返回结构；
- 补接口契约测试（路径、状态码、错误 code）。

### Phase 2：前端逐域迁移

按风险从低到高：

1. meta/settings；
2. projects/ops/assets/snapshots/trash；
3. tools；
4. runs/approvals/video-edits；
5. agent。

每迁完一域，旧路由标记 deprecated。

### Phase 3：清理

- 前端全部使用 v1；
- 确认外部调用（MCP、脚本、旧浏览器标签）不再依赖旧路径；
- 删除旧路由；
- 更新 MCP 文档和 daemon README。

## 6. 不建议现在做的事

- 不要重写 `ops`、`runs`、`approvals`、`video-edits` 的状态机；
- 不要把 `video-edits` 强行并入 `runs`；
- 不要为了 REST 美观把动作全部改成 PATCH；`cancel/restore/decision/retry` 作为动作子资源更直观；
- 不要在同一个提交里同时改路径、返回结构和业务逻辑。

## 7. 建议的下一步

先确认以下三项，再进入 Phase 1：

1. 项目列表是否接受改为“摘要 + 详情”（会影响首页加载方式）；
2. v1 是否采用统一 `{ data, meta }` 包层（会影响所有前端 API 封装）；
3. Agent 的 `prompt` 是否改名为 `messages`（会影响 ACP 面板调用的接口）。

确认后再出具体的“旧路径 → 新路径”代码级映射和迁移任务拆分。
