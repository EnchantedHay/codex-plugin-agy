---
name: codex-status
description: 查看当前项目中的 Codex 任务、后台进度与完成状态。
---

运行 `status`，按需传一个任务 ID。`--wait` 等待状态更新至结束，`--timeout-ms <ms>` 设置等待上限。列出任务种类、ID 和状态。需要查看输出时使用 `/codex-result <ID>`。

查询长任务时报告已运行时长和最近一次 Codex 活动时间。若为 `unknown`，说明暂时无法确认 worker 是否存活，可按同一 ID 复查。`unreadable` 表示该条历史记录无法读取。

用终端工具执行本插件的 Node 入口。根据本 SKILL.md 的实际加载路径向上两级取得插件根目录，解析出脚本的绝对路径。工作目录使用用户正在处理的项目。

```text
node "<插件根目录>/scripts/companion.mjs" status --cwd "<项目绝对路径>" [参数]
```
