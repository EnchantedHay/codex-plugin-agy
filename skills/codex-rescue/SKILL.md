---
name: codex-rescue
description: 将排查、修复或后续工作委派给 Codex，支持后台执行及续接上次任务。
---

运行 `rescue`，将用户的完整任务作为正文。调查默认只读，仅在用户要求修改或指定 `--write` 时传入写权限。支持 `--background`、`--wait`、`--fresh`、`--resume`、`--resume-job <任务 ID>`、`--model <name|spark>` 和 `--effort <level>`。报告输出中的任务 ID，前台执行后同时展示完整结果。

后续请求优先使用用户指定的任务 ID，或本对话中对应任务返回的 ID，传给 `--resume-job`。使用 `Job ID` 或 `Started` 后面的插件任务 ID。`codex resume` 后面的是 Codex 线程 ID。若本对话里有多个可能的目标，先确认目标。用户明确要求续接本项目最近的任务且没有指定目标时可用 `--resume`。新的独立任务开启新线程。

用户指定 `--background` 时，使用 Antigravity 的后台终端任务。调用 `run_command` 运行下方 Node 命令，把用户的 `--background` 替换为 `--host-task`，设置 `WaitMsBeforeAsync` 为 1000 毫秒并保留任务（支持时设 `RunPersistent` 为 true）。Node 会先输出 `Started <任务 UUID>`，再等待 Codex 完成。若尚未看到这行，请查看该终端任务的日志或执行同一入口的 `status`。报告实际的 Codex UUID 后，允许宿主继续管理终端任务。普通终端用户仍可直接使用 Node 入口的 `--background`。

根据本 SKILL.md 的实际加载路径向上两级取得插件根目录，解析出脚本的绝对路径。工作目录使用用户正在处理的项目。

```text
node "<插件根目录>/scripts/companion.mjs" rescue --cwd "<项目绝对路径>" [参数]
```

多行正文或含 shell 特殊字符的文本请通过文件编辑工具写入工作树外的临时 UTF-8 文件，传 `--prompt-file <绝对路径>`。命令返回后清理该临时文件。
