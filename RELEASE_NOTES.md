# solgrid-canvas v0.3.6

0.3.6 是图片尺寸异常的 bugfix 版本。

## 修复

- **图片尺寸误显示为 1024×1024**
  - `readImageMeta` 在加载失败、超时或没有 intrinsic size 时返回 `null`，不再伪造 1024×1024；
  - 图片生成、重试、多产物、助手图片路径不再用失败探测覆盖 daemon 已写入的真实尺寸；
- **历史数据修复**
  - daemon 读取项目时，对 `naturalWidth/naturalHeight` 缺失或正好是 1024×1024 的图片节点，按 `assets/` 文件头重新计算；
  - 按文件 mtime/size 缓存，避免每次加载全量读盘；
  - 下次保存项目时把修正后的尺寸写回 `canvas.json`。

## 版本

- `0.3.6`；
- 数据格式仍为 `schemaVersion: 1`，无协议或数据结构变更。

## 验证

- `web` 全量 `tsc --noEmit` 通过；
- `daemon/smoke.mjs` 通过；
- 已用 1536×864 的临时 PNG + 错误 metadata 验证 daemon 读取修复。

升级后需要重启 daemon，历史图片尺寸才会按资产文件头自动校正。
