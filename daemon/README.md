# canvas daemon（M0 + M1 后端）

本地 daemon 是 solgrid canvas 的执行与存储中心：画布项目与资产生成物落在本机文件系统，生成任务走这里的队列。

零运行时依赖：只用 Node 内置模块（`http` / `fs` / `crypto`），**不需要 npm install**。

前置：Node ≥ 22、solgrid CLI ≥ 0.7（需要 `tools` 子命令）。

## 运行

```bash
node daemon/server.mjs          # 或 npm run daemon（仓库根新增脚本后）
```

启动后打印：

```
[daemon] listening http://127.0.0.1:17371
[daemon] projects: C:\Users\<you>\.solgrid-canvas\projects
[daemon] token file: C:\Users\<you>\.solgrid-canvas\daemon.json
```

首次启动会生成访问令牌，写在 `~/.solgrid-canvas/daemon.json`（Linux/macOS 为 0600）。把令牌填进 `web/.env.local`：

```bash
CANVAS_DAEMON_URL=http://127.0.0.1:17371
CANVAS_TOKEN=<daemon.json 里的 token>
```

> token 只被 Vite dev server 读取（`loadEnv`），由代理注入 `x-canvas-token` 请求头，**不进浏览器 bundle**。

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `CANVAS_PORT` | `17371` | 监听端口；只绑定 `127.0.0.1` |
| `CANVAS_HOME` | `~/.solgrid-canvas` | 数据根目录（测试时指向临时目录） |
| `CANVAS_TOKEN` | 自动生成 | 覆盖令牌（CI / 临时实例用） |

## 数据布局

```
~/.solgrid-canvas/
├── daemon.json                 # { token }
├── canvas.db                   # run 账本 + 工具目录缓存（node:sqlite）
├── tmp/                        # 提交给 CLI 的 body 临时文件
└── projects/<id>/
    ├── project.json            # 元信息：标题/时间/背景/视口/rev
    ├── canvas.json             # JSON Canvas 1.0：nodes + edges，扩展字段在 x-solgrid
    └── assets/                 # 内容寻址资产：<sha256>.<ext> + <sha256>.json
```

`canvas.json` 是标准 **JSON Canvas 1.0**：节点用 `id/type/x/y/width/height/text/file`，连线用 `fromNode/toNode`；solgrid 的原始节点类型、标题、生成参数放在 `x-solgrid` 里。**Agent 与 Obsidian 都能直接读写这个文件。**

## 接口（v1）

所有业务接口统一在 `/api/v1` 下，旧 `/api/*` 返回 404。成功响应：

```json
{ "data": {}, "meta": {} }
```

失败响应：

```json
{ "error": { "code": "not_found", "message": "…", "details": {} } }
```

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | 存活检查（免 token，不走包层） |
| GET | `/api/v1/meta` | 版本、数据目录 |
| GET | `/api/v1/projects` | 项目摘要列表（`?include=document` 取完整文档） |
| GET | `/api/v1/projects/:id` | 单项目完整文档 |
| PUT | `/api/v1/projects/:id` | 保存项目（body: `{project, expectRev?}`） |
| DELETE | `/api/v1/projects/:id` | 删除项目目录 |
| POST | `/api/v1/projects/:id/ops` | 增量 op，支持 `expectRev` / `idempotencyKey` |
| GET | `/api/v1/projects/:id/ops` | op 日志 |
| GET | `/api/v1/events?client=<id>` | SSE：`project.updated` / `project.deleted` / `run.updated` |
| POST | `/api/v1/projects/:id/assets?mime=…` | 上传二进制 |
| GET | `/api/v1/projects/:id/assets/:file` | 读取资产（支持 Range） |
| POST | `/api/v1/projects/:id/assets/gc` | 清理孤儿资产 |
| GET | `/api/v1/projects/:id/diagnostics/assets` | 资产完整性 |
| GET | `/api/v1/projects/:id/diagnostics/layout` | 布局检查 |
| GET/POST | `/api/v1/projects/:id/snapshots` | 快照列表/创建 |
| POST | `/api/v1/projects/:id/snapshots/:snap/restore` | 回滚 |
| DELETE | `/api/v1/projects/:id/snapshots/:snap` | 删除快照 |
| GET/PUT | `/api/v1/settings` | 偏好设置 |
| GET | `/api/v1/trash` | 回收站 |
| POST | `/api/v1/trash/:trashId/restore` | 恢复 |
| DELETE | `/api/v1/trash/:trashId` | 彻底删除 |
| GET | `/api/v1/tools?q=…` | 工具搜索 |
| GET | `/api/v1/catalog` | 完整工具目录 |
| GET | `/api/v1/tools/inspect?provider=&endpoint=` | 工具 schema / skeleton |
| POST | `/api/v1/runs` | 入队生成 |
| GET | `/api/v1/runs?projectId=` | run 列表 |
| GET | `/api/v1/runs/:id` | 单个 run |
| POST | `/api/v1/runs/:id/cancel` | 取消 |
| POST | `/api/v1/runs/:id/retry` | 重试 |
| DELETE | `/api/v1/runs/:id` | 删除记录 |
| GET/POST | `/api/v1/approvals` | 审批列表/创建 |
| GET | `/api/v1/approvals/:id` | 审批详情 |
| POST | `/api/v1/approvals/:id/decision` | 审批决策 |
| POST | `/api/v1/video-edits` | 创建视频片段任务 |
| GET | `/api/v1/video-edits/:id` | 查询 |
| POST | `/api/v1/video-edits/:id/cancel` | 取消 |

所有 `/api/v1/*` 都需要 `x-canvas-token`。写入时 **`data:` / `blob:` 地址会被剥离**（画布文档只允许 `storageKey`）。

## Agent 接入（MCP）

```bash
node bin/solgrid-canvas.mjs install --agent codex|claude|dsh
```

注册的是 stdio MCP：`node daemon/mcp.mjs`。它不重复实现业务，全部转发给 daemon；daemon 没起时会自动拉起。工具包括 `canvas_get_state` / `canvas_apply_ops` / `canvas_place_artifacts` / `canvas_import_local` / `canvas_run_nodes` / `canvas_get_approval` / `canvas_wait_approval` / `canvas_watch_run` / `canvas_cancel_run` 等。

## 元信息

`GET /api/meta` 返回 `{ root, projectsDir, version }`，前端用它把 `asset:<project>/<file>` 还原成本机文件路径（节点信息面板展示/复制）。

## rawBody 契约

- 画布文档里 `metadata.rawBody` 是 **JSON 字符串**（编辑器文本）；daemon 的 `params.rawBody` 是 **对象**。
- `POST /api/runs` 接受对象或 JSON 字符串；非法 JSON / 非对象返回 400 `invalid_raw_body`。
- rawBody 里的 `data:` URL 会落成项目资产；`asset:` 引用会经 `files upload` 转公网 URL 后再提交。
- `GET /api/v1/tools/inspect` 额外返回 `skeleton`（按 body schema 生成），可直接改后作为 rawBody。

## 视频片段重生成

```
POST /api/video-edits   {projectId,sourceNodeId,start,end,prompt,mode:"flf"|"videoedit",resolution,replace}
GET  /api/video-edits/:id
POST /api/video-edits/:id/cancel
```

- `flf`：ffmpeg 抽首尾帧 → `wan2.7-i2v`（duration=片段秒数）→ 拼接
- `videoedit`：ffmpeg 裁片段（带 0.3s 把手）→ `wan2.7-videoedit` → 裁回精确区间 → 拼接
- 拼接用原视频完整音轨；产物落 assets 后新建子节点（或替换原节点）
- 依赖本机 `ffmpeg` / `ffprobe`；测试可用 `CANVAS_VIDEO_EDIT_FAKE=1` 跳过平台生成

## 画布 → Agent（ACP）

每个画布多个对话，数据落在 `projects/<id>/agent/`（`conversations.json` + `transcripts/<conversationId>.json`）。

```bash
# 列表 / 新建 / 重命名 / 删除
curl      /api/v1/projects/:id/agent/conversations
curl -XPOST /api/v1/projects/:id/agent/conversations -d '{"title":"…"}'
curl -XPATCH /api/v1/projects/:id/agent/conversations/:cid -d '{"title":"…"}'
curl -XDELETE /api/v1/projects/:id/agent/conversations/:cid

# 单个对话
curl      /api/v1/projects/:id/agent/conversations/:cid/transcript
curl -XPOST /api/v1/projects/:id/agent/conversations/:cid/messages -d '{"text":"…"}'
curl -XPOST /api/v1/projects/:id/agent/conversations/:cid/cancel
curl -XPOST /api/v1/projects/:id/agent/conversations/:cid/model -d '{"configId":"model","value":"…"}'
curl -XPOST /api/agent/permissions/:id -d '{"allow":true}'
```

- 默认适配器：本机 DSH 桌面版（`ELECTRON_RUN_AS_NODE=1 <exe> resources/app.asar/.../bin.js --profile acp`）
- 自定义：`CANVAS_ACP_COMMAND` + `CANVAS_ACP_ARGS`（JSON 数组）
- 会话持久化在项目目录 `agent-session.json`，daemon 重启后自动 resume（历史消息不重放）；模型/凭证来自 Agent 自身
- 桌面版与 ACP 的配置默认隔离：`solgrid-canvas sync-config` 可把 desktop profile 的 `agent-default-model` / `llm-pi-ai.providers`（不含凭证）同步到 ACP profile，并映射成 `acp` 行的默认模型

## 生成审批

```
POST /api/approvals              {projectId,nodeId,provider,endpoint,params} → {id,status}
GET  /api/approvals?projectId=   待审批列表
GET  /api/approvals/:id          状态（pending/approved/denied/expired）
POST /api/approvals/:id/decision {allow:true|false}
```

审批默认只存在内存、5 分钟过期。`CANVAS_AUTO_APPROVE=1` 仅用于测试。

## 自测

```bash
node daemon/smoke.mjs       # 存储 / 鉴权 / 资产（20 项）
node daemon/smoke-runs.mjs  # run 队列 / 产物落地 / 记账（用假 CLI，11 项，不花钱）
```

`smoke-runs.mjs` 通过 `CANVAS_SOLGRID_BIN` 指向 `daemon/test/fake-solgrid.mjs`，不联网、不扣费。
真实 CLI 路径由 `CANVAS_SOLGRID_BIN` 默认值 `solgrid` 使用；Windows 上经 shell 执行 `.cmd`，进入命令行的参数都会先做字符白名单校验。


## 浏览器 E2E

```bash
CANVAS_BASE=http://127.0.0.1:17371 CANVAS_PROJECT=<id> node daemon/e2e-browser.mjs
```

只读真实画布页面，不发起生成；无 Chrome 时用 `CHROME_PATH` 指定。
