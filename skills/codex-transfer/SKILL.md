---
name: codex-transfer
description: 将当前 Antigravity 对话的工作上下文交接给可在 Codex CLI 继续的线程。
---

根据当前对话写一份交接摘要，包含目标、约束、关键决定、涉及的文件、已做的验证及下一步。保持用户的语言，略去密钥等凭据。将摘要作为正文运行 `transfer`。如果用户提供了现成交接文件，则用 `--prompt-file` 读取。成功后给出实际返回的 `codex resume <线程 ID>`。

用终端工具执行本插件的 Node 入口。根据本 SKILL.md 的实际加载路径向上两级取得插件根目录，解析出脚本的绝对路径。工作目录使用用户正在处理的项目。

```text
node "<插件根目录>/scripts/companion.mjs" transfer --cwd "<项目绝对路径>" [参数]
```

多行正文或含 shell 特殊字符的文本请通过文件编辑工具写入工作树外的临时 UTF-8 文件，传 `--prompt-file <绝对路径>`。命令返回后清理该临时文件。
