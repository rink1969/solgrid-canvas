# solgrid-canvas v0.3.5

0.3.5 是视频声音参数的 bugfix 版本。

## 修复

- **Seedance 2.0 fast/mini/2.x 无声**：
  - 前端 Solgrid 运行参数现在会回填全局「生成声音」默认值；
  - daemon Seedance family 在未指定时不再显式发送 `generate_audio:false`，默认生成同步音频；
- **wan3.0 / wan3.0-prime 默认声音**：
  - 未指定 `generateAudio` 时显式发送 `audio:true`；
  - `wan3.0-prime` 补进 wan3 family 路由，避免落到 unsupported/raw；
- **wan2.7 系列**：模型没有生成音频开关，代码不额外传参数，保持平台默认；不会主动关闭声音；
- 片段重生成仍保留原视频完整音轨。

## 版本

- `0.3.5`；
- 数据格式仍为 `schemaVersion: 1`，无协议或数据结构变更。

## 验证

- `web` 全量 `tsc --noEmit` 通过；
- `daemon/smoke.mjs` 通过；
- 已生成的无声音视频需要重新生成后才会带音轨。
