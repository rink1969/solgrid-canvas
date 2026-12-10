# solgrid-canvas v0.4.0

0.4.0 是 daemon HTTP API 的大版本重构，前后端同版本发布，不保留旧 API。

## 破坏性变更

- 所有业务接口统一到 `/api/v1`，旧 `/api/*` 返回 404。
- 成功响应统一为 `{ data, meta? }`，失败统一为：

  ```json
  { "error": { "code": "not_found", "message": "…", "details": {} } }
  ```

- 项目列表默认返回摘要；完整文档使用 `GET /api/v1/projects/:id`，或列表加 `?include=document`。
- 工具目录：`/api/v1/catalog`、`/api/v1/tools/inspect`、`/api/v1/tools?q=`。
- 诊断：`/api/v1/projects/:id/diagnostics/layout`、`/diagnostics/assets`。
- Agent 发消息：`/api/v1/projects/:id/agent/conversations/:cid/messages`。
- 资产 URL 改为 `/api/v1/projects/:id/assets/:file`。

## 前端

- 新增统一 `web/src/services/api/http.ts`：负责 v1 前缀、clientId、`{data}` 解包和 `{error}` 抛出。
- daemon、agent、approvals、settings、solgrid、video-edit、assets 全部迁移到 v1。
- 项目同步通过 `?include=document` 一次性取完整文档，保留现有内存 store 行为。

## E2E

- 新增 `npm run e2e`，使用独立临时 `CANVAS_HOME`、独立 daemon/Vite/Chrome，不接触用户项目。
- 默认执行一次真实图片生成；`E2E_REAL_GENERATION=0` 可跳过。
- 覆盖：v1 契约、旧路径 404、项目摘要/详情、真实生成与尺寸回填、ops 分组、非法 op 错误、资产上传/读取、诊断接口、浏览器真实渲染与运行时异常。
- 可选环境变量：`E2E_PROVIDER`、`E2E_ENDPOINT`、`E2E_PROMPT`。

## 验证

- `web` 全量 `tsc --noEmit` 通过；
- `daemon/smoke.mjs`、`smoke-runs.mjs`、`smoke-mcp.mjs`、`smoke-agent.mjs` 通过；
- `smoke-video-edit.mjs` 在无 ffmpeg 环境跳过；
- `npm run e2e`（真实生成）通过。
