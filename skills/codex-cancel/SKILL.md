---
name: codex-cancel
description: 按任务 ID 取消当前项目中正在运行的 Codex 后台工作。
---

运行 `cancel [任务 ID]`。省略 ID 时选取本项目最近启动且仍在运行的任务。按实际返回的状态报告结果；如果仍为 running，稍后再用 `status <ID>` 核对。

用终端工具执行本插件的 Node 入口。根据本 SKILL.md 的实际加载路径向上两级取得插件根目录，解析出脚本的绝对路径。工作目录使用用户正在处理的项目。

```text
node "<插件根目录>/scripts/companion.mjs" cancel --cwd "<项目绝对路径>" [参数]
```
