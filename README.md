# codex-plugin-agy

在 Antigravity 对话里请 Codex 审查代码、排查失败的测试，或接手一个修复。你可以先让 Codex 只读调查，看过结论后，再让它在同一线程里修改代码。

这是一个 Antigravity 原生插件，工作流参考了 OpenAI 为 Claude Code 提供的插件。Antigravity 通过本机的 `codex exec` 委派任务，使用你已有的 Codex 登录状态、模型配置和额度。[参考项目 codex-plugin-cc](https://github.com/openai/codex-plugin-cc)

## 安装与首次审查

准备好支持本地插件的 Antigravity CLI（`agy`）、Node.js 20+ 和 Git。如果这台机器还没有配置 Codex，在终端运行：

```sh
npm install -g @openai/codex
codex login
```

克隆并安装插件：

```sh
git clone https://github.com/EnchantedHay/codex-plugin-agy.git
cd codex-plugin-agy
agy plugin install .
agy plugin list
```

安装后，`agy plugin list` 应显示已启用的 `codex-plugin-agy`。

在**你要审查的项目**里新开 Antigravity 对话，依次输入：

```text
/codex-setup
/codex-review
```

第一条检查 Codex 版本、登录状态和当前项目的结束审查开关。第二条审查 Git 改动并返回发现。如果当前范围没有改动，插件会直接提示。

## 命令速查

| 在 Antigravity 中输入 | 用途 |
| --- | --- |
| `/codex-review` | 用 Codex 原生审查器只读检查工作树或分支。 |
| `/codex-adversarial-review <关注点>` | 让 Codex 质疑某项设计，检查假设、取舍和失败场景。 |
| `/codex-rescue <任务>` | 委派调查或修复，支持后台执行和续接线程。 |
| `/codex-transfer` | 把当前对话整理成交接摘要，在 Codex CLI 中继续。 |
| `/codex-status [任务 ID]` | 列出项目任务，或查看单项任务的状态和最近活动。 |
| `/codex-result [任务 ID]` | 读取保存的完整答复，以及可用的 Codex 线程 ID。 |
| `/codex-cancel [任务 ID]` | 请求取消运行中的任务。已经写入的修改会保留。 |
| `/codex-setup` | 检查环境，开启或关闭当前项目的结束审查。 |

## 常用工作流

### 提交前审查改动

`/codex-review` 默认等待结果。工作树有改动时，审查包括已暂存、未暂存和未跟踪的文件。工作树干净时，插件尝试查找默认分支作为基线。要检查当前分支已经提交的改动，可以明确指定基线：

```text
/codex-review --base main
```

如果你已经知道想验证什么，把问题交给 `/codex-adversarial-review`。它接受具体的关注点，并使用相同的范围选择规则：

```text
/codex-adversarial-review --base main 两个请求同时刷新缓存时，较旧的结果会不会覆盖新值？
```

### 先调查，再修复

先把问题交给 Codex。调查默认使用只读沙箱：

```text
/codex-rescue 找出为什么支付回调测试单独运行能通过，整套运行却会失败
```

看过调查结论后，将下面的 `<任务 ID>` 替换为上一步返回的 `Job ID`。`--resume-job` 沿用该次调查的上下文，`--write` 允许 Codex 修改工作区：

```text
/codex-rescue --resume-job <任务 ID> --write 修复测试间共享的状态，并运行相关测试
```

同一项目里的多个 Antigravity 对话共享任务记录。如果要继续最近启动且已完成的 rescue，也可以用 `--resume`。需要为单次调查指定模型或推理强度时，可传 `--model <模型名>` 或 `--effort high`。

### 把长任务放到后台

在交互对话中加 `--background`，拿到任务 ID 后可以继续其他工作。下面三条命令分别用于启动、查询和读取结果：

```text
/codex-rescue --background 排查 CI 中偶发的集成测试超时
/codex-status <任务 ID>
/codex-result <任务 ID>
```

`status` 会显示运行时长、worker 心跳和最近一次 Codex 活动时间。Codex 长时间思考时，心跳仍可更新。`unknown` 表示暂时无法确认 worker 是否存活，可以稍后复查。需要停止时，用 `/codex-cancel <任务 ID>`。

### 把当前工作交给 Codex CLI

在 Antigravity 对话中输入 `/codex-transfer`。插件会把目标、关键决定、相关文件、已做的验证和待办整理成摘要，创建一个持久的 Codex 线程。在项目终端运行它返回的命令即可继续：

```sh
codex resume <线程 ID>
```

**任务 ID** 用于插件里的查询、取消和 `--resume-job`。**线程 ID** 用于终端里的 `codex resume`。

## 可选的结束审查

输入 `/codex-setup --enable-review-gate` 后，每当 Antigravity 准备正常结束一轮、且工作树有改动时，Stop 钩子会请 Codex 做一次只读审查。发现阻塞问题时，Antigravity 有一次继续处理的机会。审查出错或超过 5 分钟时允许结束。

这个开关按项目保存，默认关闭。用 `/codex-setup --disable-review-gate` 可以关闭它。

## 常见问题

**复杂任务会在 10 分钟后超时吗？**

常规审查和委派默认一直等到 Codex 完成。官方 CLI 的 `agy -p` 默认也没有整轮时限，可以在目标项目目录用下面的命令查看 Antigravity 的进度事件。在 CI 中需要时间预算时，可显式传入 `--print-timeout`。无人值守运行前，应给本次任务需要的终端命令配置相应权限。[Antigravity 无头模式文档](https://antigravity.google/docs/cli/headless/)

```sh
agy -p "/codex-rescue --wait 排查集成测试失败的原因" --output-format stream-json
```

`/codex-status <任务 ID> --wait` 默认最多等 4 分钟就返回当前状态。这个时限只作用于本次查询，Codex 任务可以继续运行。

**关闭 Antigravity 后，后台任务还能继续吗？**

对话中的后台任务由 Antigravity 管理，退出宿主可能中断任务。如果打算关闭 Antigravity，请从独立终端启动。在本 README 所在目录运行下面的命令，把路径替换为你的目标项目：

```sh
node ./scripts/companion.mjs rescue --cwd "/path/to/project" --background "排查集成测试超时"
node ./scripts/companion.mjs status --cwd "/path/to/project"
```

**任务记录保存在哪里？**

任务状态、结果和审查开关默认保存在 `~/.gemini/codex-plugin-agy/<项目路径哈希>/`。设置环境变量 `CODEX_AGY_DATA` 可以指定数据根目录。

## 开发与验证

在本 README 所在目录运行。集成测试使用临时 Git 仓库和模拟 Codex CLI，可以离线验证任务流程。

```sh
agy plugin validate . --strict
node --test ./tests/companion.test.mjs
```
