---
name: codex-adversarial-review
description: 请 Codex 质疑改动的设计假设、边界条件与取舍，可指定审查重点。
---

运行 `adversarial-review`，支持 `--base <ref>`、`--scope auto|working-tree|branch`、`--background`、`--wait`、`--model <model>`。将用户给定的关注点作为正文。向用户展示完整发现、文件位置和建议。

用户指定 `--background` 时，使用 Antigravity 的后台终端任务。调用 `run_command` 运行下方 Node 命令，把用户的 `--background` 替换为 `--host-task`，设置 `WaitMsBeforeAsync` 为 1000 毫秒并保留任务（支持时设 `RunPersistent` 为 true）。Node 会先输出 `Started <任务 UUID>`，再等待 Codex 完成。若尚未看到这行，请查看该终端任务的日志或执行同一入口的 `status`。报告实际的 Codex UUID 后，允许宿主继续管理终端任务。普通终端用户仍可直接使用 Node 入口的 `--background`。

根据本 SKILL.md 的实际加载路径向上两级取得插件根目录，解析出脚本的绝对路径。工作目录使用用户正在处理的项目。

```text
node "<插件根目录>/scripts/companion.mjs" adversarial-review --cwd "<项目绝对路径>" [参数]
```

多行正文或含 shell 特殊字符的文本请通过文件编辑工具写入工作树外的临时 UTF-8 文件，传 `--prompt-file <绝对路径>`。命令返回后清理该临时文件。
