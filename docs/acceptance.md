# 开源交付验收（2026-12-13）

已在 Linux 环境实际执行：

- Node.js 22 与 24：14 条 CLI 端到端测试全部通过。
- 既有 Vitest 回归：115 条测试全部通过（114 内核 + 1 网站入口）。
- Chromium 直接打开生成的 `file://` HTML：首页、对象搜索与档案、七条流、反例、验收场景、仿真前后退与重置、场景复制被拒后的可见文本回退、有效/无效图谱导入、独立仿真、前提拒绝、手机抽屉。
- 从新建代码仓库运行启动命令，再通过生成的离线页面读回项目名和文件。
- 浏览器过程中 0 外部 HTTP 请求、0 未捕获页面异常。
- 真实命令验证：无基线非零；新增违反、保证变弱、证据降级非零；规则修复并有点名回归测试后目标验收通过。
- ZIP 解压到干净临时目录，无 node_modules，14 条 CLI 测试与离线浏览器流程通过。
- 重复打包产生相同 SHA-256；归档目录检查不含 Git 元数据、密钥、依赖或网站构建结果。

## 尚未声称验证

- macOS / Windows：已配置 GitHub Actions 矩阵，但本地环境无法执行这两个系统，需以仓库中的实际 CI 结果为准。
- 其他浏览器、全部助手平台、全部语言与超大仓库：没有全覆盖保证。
- 不执行被分析项目的测试，不运行 TLC，不自动生成可运行业务测试，不把模型检查当作代码证明。
- 真实性能依赖用户提供的轨迹；虚构示例不作为实测证据。

## Agent-skill release (2026-12-13, Archify's flow)

The skill is the `atlas/` folder exactly as it sits in the repository; there is no installer of our own.

Verified on Linux, Node 24:

- The standard skills installer (`npx skills add`) run against a local checkout lists exactly one skill, `atlas`, and installs it for the `claude-code` target with `--copy`.
- `atlas.cjs doctor` passes in that installed copy; a fresh project in a path with a space was analysed from it, queried with `--top`, and the result browsed offline with 0 external requests and 0 page errors.
- 17 CLI and skill tests pass (including: the skill folder holds only runtime files, every link and script named in `SKILL.md` exists, `doctor` fails with the missing file named). 115 kernel and site tests pass.
- Every command printed in `README.md` was run once as written.
- The fallback zip is byte-identical across two runs and passes `doctor` after extraction.

Not verified:

- Installing from the public GitHub address: the repository address is still a placeholder (`<owner>/atlas`) in `README.md` and `llms.txt`.
- Agent targets other than `claude-code`; an agent actually following `llms.txt` end to end.
- macOS and Windows, which run only in CI.
