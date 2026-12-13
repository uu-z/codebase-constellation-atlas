# Atlas · 项目的全景投影 OS

把代码仓库采集成一份有出处的图谱，再从同一份事实查看架构、复杂度、性能疑点、测试缺口、依赖、规则和验收。目录是入口，不需要先选择图表类型。

**核心完全本地：无需账号、API 密钥、云服务或 npm 安装。** 产品在 `atlas-skill/`，网站代码只用于预览。

## 环境

- Node.js **22 或 24**（`node --version`）。
- Git 可选：有提交历史时补充改动次数；没有 Git 或没有历史时仍可采集。
- 现代浏览器，直接打开生成的 HTML，断网也能使用。
- 自动引用解析主要支持 JS / TS / Python；其他列出的代码语言只有文件清单和基础度量，语义关系需助手补充。

## 三分钟看示例

下载仓库 ZIP 并解压，在仓库根目录执行：

```sh
node atlas-skill/scripts/build.cjs atlas-skill/examples/shopcore.graph.json -o atlas-demo.html
```

双击 `atlas-demo.html`。从首页进入对象档案，搜索对象，查看结论；打开订单状态机即可运行模型、重放反例。

`shopcore` 是虚构演示，不是实测项目。`zustand` 是固定提交的采集示例，详见 [第三方说明](atlas-skill/THIRD_PARTY.md)。

## 分析自己的仓库

从下载的 Atlas 根目录运行，把 `../my-project` 换成你的仓库路径（带空格时加引号）：

```sh
node atlas-skill/scripts/atlas.cjs ../my-project --out ../atlas-output
```

输出目录包含 `atlas.collected.json`（原始采集）、`atlas.graph.json`（校验后的事实）、`atlas.html`（离线投影）。双击 HTML 即可；页面也支持拖入合格的图谱 JSON。

不写 `--out` 时输出到被分析仓库。第二次运行读取上一份图谱，显示变化；输出目录应专用于 Atlas，不要把要分析的代码放进去。

脚本**不运行目标项目代码或测试，不联网**。没有覆盖率报告、性能轨迹或模型，就如实留空；不能自动从任意代码推导完整业务状态机。

## 让编程助手补齐业务事实

给你已有的编程助手这段指令（替换目录）：

> 读取 Atlas 包里的 atlas-skill/SKILL.md，按流程分析我的项目。先运行 scripts/atlas.cjs，读懂需要补充的代码，把状态机、规则、测试标注、验收场景和确认的问题写到我的项目根目录 atlas.agent.json。每条带出处，不编耗时或证据；重新合并后汇报收益榜和未走通的流。

助手执行命令时必须使用 Atlas 包的实际脚本路径。没有专属平台插件依赖；未宣称验证所有助手产品。

默认读取 **目标仓库根目录** 的 `atlas.agent.json`，与输出目录无关。也可以显式指定片段（优先于默认）：

```sh
node atlas-skill/scripts/atlas.cjs ../my-project --out ../atlas-output --agent ../my-project/atlas.agent.json
```

片段格式、测试标注、规则与模型说明见 [技能流程](atlas-skill/SKILL.md) 和 [图谱参考](atlas-skill/reference/graph.md)。不要手改银层图谱或生成页面。

## 改动之前与之后

```sh
node atlas-skill/scripts/query.cjs ../atlas-output/atlas.graph.json --top
node atlas-skill/scripts/query.cjs ../atlas-output/atlas.graph.json src/example.ts impact
node atlas-skill/scripts/query.cjs ../atlas-output/atlas.graph.json src/example.ts tests
node atlas-skill/scripts/atlas.cjs ../my-project --out ../atlas-output --check
```

查询对象可以是图谱 id 或已采集文件路径；不在图谱中的路径会明确报错。支持 `about / impact / rules / model / accept / tests / deps`，加 `--json` 返回结构化结果。

**先普通运行建立基线，再修改后 `--check`。** 首次 `--check` 没有基线会非零退出；目标未达成或无法判定、新增违反、保证变弱、证据降级也非零退出。没有声明目标时，检查的是三条总闸，并不表示所有历史问题都已解决。需要验收具体问题时，在片段声明 `goals`。

```sh
node atlas-skill/scripts/tests.cjs atlas-skill/examples/shopcore.graph.json sm:order
node atlas-skill/scripts/simulate.cjs atlas-skill/examples/shopcore.graph.json sm:order -o order.sim.html
node atlas-skill/scripts/export-tla.cjs atlas-skill/examples/shopcore.graph.json sm:order -o Order.tla
```

这些是模型推导的清单、仿真和导出，不是可运行业务测试，也不是对真实代码的形式化证明。TLA+ 导出不运行 TLC。

## 常见情况

- `--help`：每条命令都提供参数说明。错误参数退出码 2；读取、校验、写入和验收失败退出码 1。
- 没有代码文件：明确失败；检查目标路径和支持语言。
- 片段 JSON 不合格：修正铜层后重跑；旧有效图谱与页面不会因生成失败被覆盖。
- 没有历史：仍能看结构；无法给出依赖历史的改动成本。
- 复制被浏览器禁止：会显示可手动选择的文本。
- 静态 N+1 / O(n²) / 造轮子只是疑点；确认或实测之前不给虚构收益。
- 图谱、HTML 和日志可能含内部文件路径与架构，请先审查再公开。

## 开发与验证

用户运行不需要这些依赖。开发者可执行：

```sh
node --test atlas-skill/test/cli-e2e.test.cjs
```

内核回归用仓库根目录的开发依赖：`bun install`，然后 `bunx vitest run --maxWorkers=2`。离线浏览器回归需要 Python 3 和 Playwright，命令是 `python3 atlas-skill/test/offline-e2e.py`（安装步骤见贡献说明）。

打包：`python3 atlas-skill/scripts/pack.py --out /tmp/atlas-skill.zip`。发布包只包含核心技能与使用说明，不含网站依赖。测试和平台矩阵见 `.github/workflows/atlas.yml`；只有已运行的结果才算已验证。

[已执行的验收与边界](atlas-skill/ACCEPTANCE.md) · [贡献](CONTRIBUTING.md) · [安全](SECURITY.md) · [MIT 许可](LICENSE)
