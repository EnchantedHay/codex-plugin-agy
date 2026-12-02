---
name: codex-result
description: 读取当前项目某个 Codex 任务的完整结果。
---

运行 `result [任务 ID]`。省略 ID 时显示最近一次任务。完整转达存储的答复，保留行号、错误和续接命令。若任务仍在运行，告知用户当前状态。

用终端工具执行本插件的 Node 入口。根据本 SKILL.md 的实际加载路径向上两级取得插件根目录，解析出脚本的绝对路径。工作目录使用用户正在处理的项目。

```text
node "<插件根目录>/scripts/companion.mjs" result --cwd "<项目绝对路径>" [参数]
```
