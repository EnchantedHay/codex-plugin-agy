---
name: codex-review
description: 用 Codex 原生审查器检查当前工作树或分支的改动。
---

运行 `review`，传入用户指定的 `--scope auto|working-tree|branch`、`--base <ref>`、`--model <model>`、`--wait` 或 `--background`。默认等待结果。工作树范围包括暂存、未暂存和未跟踪文件。向用户展示完整审查输出与文件位置。在本次审查中仅报告发现。

用户指定 `--background` 时，使用 Antigravity 的后台终端任务。调用 `run_command` 运行下方 Node 命令，把用户的 `--background` 替换为 `--host-task`，设置 `WaitMsBeforeAsync` 为 1000 毫秒并保留任务（支持时设 `RunPersistent` 为 true）。Node 会先输出 `Started <任务 UUID>`，再等待 Codex 完成。若尚未看到这行，请查看该终端任务的日志或执行同一入口的 `status`。报告实际的 Codex UUID 后，允许宿主继续管理终端任务。普通终端用户仍可直接使用 Node 入口的 `--background`。

根据本 SKILL.md 的实际加载路径向上两级取得插件根目录，解析出脚本的绝对路径。工作目录使用用户正在处理的项目。

```text
node "<插件根目录>/scripts/companion.mjs" review --cwd "<项目绝对路径>" [参数]
```
