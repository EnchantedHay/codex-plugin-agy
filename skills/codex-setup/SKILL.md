---
name: codex-setup
description: 检查本机 Codex 的安装、登录状态，并按请求开启或关闭当前项目的结束审查。
---

运行 `setup`。如果用户指定 `--enable-review-gate` 或 `--disable-review-gate`，传入对应选项。报告版本、登录状态及开关状态。需要安装时提供 `npm install -g @openai/codex`，需要登录时请用户在自己的终端运行 `codex login`。

用终端工具执行本插件的 Node 入口。根据本 SKILL.md 的实际加载路径向上两级取得插件根目录，解析出脚本的绝对路径。工作目录使用用户正在处理的项目。

```text
node "<插件根目录>/scripts/companion.mjs" setup --cwd "<项目绝对路径>" [参数]
```
