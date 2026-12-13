# 图谱结构

一份图谱只有九类数据。图的种类再多，这个结构也不变。

```jsonc
{
  "meta": { "schema": "atlas.graph/4", "project": "名称", "description": "一句话", "commit": "可选", "synthetic": false, "inputs": "合并时自动写入" },
  "layers":    [{ "id", "name", "scheme", "order", "allow": ["可依赖的分层 id"] }],
  "entities":  [{ "id", "kind", "name", "parent?", "layer?", "note?", "metrics?": {}, "attrs?": {}, "source": { "file", "line?" }, "origin" }],
  "relations": [{ "id", "kind", "from", "to", "label?", "attrs?": {}, "source", "origin" }],
  "traces":    [{ "id", "name", "kind", "measured", "unit?", "steps": [], "source", "origin" }],
  "tables":    [{ "id", "name", "outcome?", "conditions": [{ "id", "name", "values": [] }], "rules": [{ "id", "name?", "when": {}, "then", "source" }], "source", "origin" }],
  "invariants":[{ "id", "name", "kind": "safety | deadlock | liveness", "scope": "状态机 id", "expr?", "why?", "fix?", "source", "origin" }],
  "paradigms": [{ "id", "paradigm": "medallion | layered | onion | machine", "roles?": { "角色": ["实体 id"] }, "scheme?": "一套分层的名称", "name?", "source", "origin" }],
  "scenarios": [{ "id", "name", "machine": "状态机 id", "given?": {}, "steps": ["动作名"], "expect": "表达式", "source", "origin" }],
  "goals":     [{ "id", "claim": "要解决的结论 id", "note?" }],
  "findings":  [{ "id", "severity", "category", "title", "why", "fix", "targets": [], "evidence": [{ "file", "line?", "note?" }], "origin", "detector?" }]
}
```

通用约定：

- 所有 `id` 在整份图谱里唯一（实体、关系、轨迹步骤、规则共用一个命名空间）。建议加前缀：`mod:`、`file:`、`st:`、`ev:`…
- `origin`：`observed`（直接读到）或 `inferred`（推断）。推断的节点和连线在图上画成虚线。
- `severity`：`critical`、`warn`、`info`。
- `targets` 可以是任何 id；指向“本该有却没有”的关系时用 `pair:<实体A>|<实体B>`（例如某个状态 × 事件的空格、某个角色 × 操作的空格）；指向规则表缺口时用校验器报告的 `gap:` id。
- `meta.previous` 也由 `merge.cjs` 写入：输出位置已有同一项目的上一份图谱时，记下它每条结论的状态，供页面和 `atlas.cjs --check` 说明“相比上一次变了什么”。
- `meta.inputs` 由 `merge.cjs` 写入：这份图谱由哪些片段生成（文件名、来自脚本还是 agent、内容摘要）。不要手写。旧版 `atlas.graph/1`、`/2`、`/3` 的图谱仍然可以载入。
- `layers[].allow` 是这个分层允许依赖的其他分层。只有写了 `allow` 才会检查越层；同一 `scheme` 内的分层才互相比较。

## 实体与关系的种类

种类名是固定词汇，投影和检测器按它们取数据。可以使用下表之外的种类（自定义投影能看到），但不会点亮矩阵里的格子。

| 实体 `kind` | 说明 | 用到的字段 |
| --- | --- | --- |
| `module` | 模块（目录或包） | `layer`，`attrs.auxiliary`（测试、示例等，不参与孤岛和中心度判断） |
| `file` | 源文件 | `parent`（所属模块），`metrics.loc` / `complexity` / `churn`，`attrs.test`；测试文件另有 `metrics.cases` / `skipped`；有覆盖率报告时 `metrics.coverage`（0 到 1）和 `attrs.coverageFrom` |
| `package` | 第三方库 | `attrs.declared`（清单里有没有）、`version`、`dev`、`ecosystem`（`npm` / `python`）、`versions`（锁文件里解析出多个版本时）、`manifest`（由子目录自己的清单声明时） |
| `class` | 类或核心对象 | `layer`（同心环分层） |
| `service` | 运行时服务、外部系统 | `attrs.replicas`（1 表示单实例），`note` |
| `machine` / `state` / `event` | 状态机及其状态、事件 | 状态和事件的 `parent` 是状态机；`attrs.initial`、`attrs.final`；状态机上可写 `attrs.vars`（见“规则”） |
| `function` / `step` | 函数及其内部步骤 | 步骤的 `parent` 是函数；`attrs.type`：`start`、`decision`、`action`、`end`；`attrs.missing` 表示代码里缺失的分支 |
| `table` / `column` | 数据表与字段 | 字段的 `parent` 是表；`attrs.pk`、`attrs.indexed` |
| `role` / `action` | 角色与可执行的操作 | |
| `route` | 页面路由 | `parent`（上级路由），`attrs.guard`（访问保护的名称） |
| `participant` | 时序图里的参与方 | |
| `dataset` | 数据产物：文件、表、队列里的一批数据 | `attrs.lineage`（它是否记录了自己由哪些输入生成），`attrs.sections`（里面有哪几类数据） |

| 关系 `kind` | 从 → 到 | 说明 |
| --- | --- | --- |
| `depends` | module→module、file→file、class→class、service→service | `attrs.typeOnly` 的不参与成环判断 |
| `transition` | state→state | `attrs.event` 写触发它的事件 id，`label` 写事件名；可选 `attrs.guard`（前提条件）和 `attrs.effect`（对变量的修改） |
| `ignores` | state→event | 明确声明“这个状态下忽略这个事件” |
| `flow` | step→step | `label` 写分支条件（是 / 否） |
| `references` | column→column | 外键 |
| `grants` | role→action | 授权 |
| `navigates` | route→route | 页面上有链接或跳转 |
| `reads` / `writes` | file 或 module → dataset 或 table | 任务读、写一份数据产物。`writes` 可带 `attrs.validated`（写入前是否校验）、`attrs.overwrite`（合并冲突怎么处理：`never`、`reported`、`silent`）；`reads` 可带 `attrs.sections`（实际接住了哪几类数据） |
| `calls` | route 或 service → module | 页面或服务调用了这个模块的接口 |
| `hosts` | service → module | 这个部署单元里跑的是哪个模块 |
| `represents` | participant → module 或 service | 时序图里的这个参与方就是代码里的哪个对象。有了它，时序图才能挂到模块的档案上 |
| `duplicates` | file→file | 两处代码逐行相同；`attrs.lines`、`attrs.fromLine`、`attrs.toLine`（脚本采集） |
| `cochange` | file→file | 经常在同一次提交里修改；`attrs.count`、`attrs.imports` |

## 轨迹

- `kind: "interaction"`：谁向谁发了什么。步骤 `{ id, from, to, label, reply? }`，`from` / `to` 是实体 id。→ 时序图。
- `kind: "request"`：一次请求的分段耗时。步骤 `{ id, label, start, dur, parent?, at? }`。→ 调用瀑布图。
  - `at` 写这一步在哪个对象里执行（模块、文件或函数的 id）。写了它，这段耗时才会出现在那个对象的档案里（“这条请求有 41% 的时间花在这里”）；不确定就不写。
- `kind: "profile"`：CPU 采样或调用栈耗时。步骤同上，`unit` 可以是 `%`。→ 火焰图。

`measured` 必填：`true` 仅限真实采集的数据。

## 规则（不变量）

规则是“这个状态机必须满足什么”。写了规则，Atlas 会把状态机所有走得到的情况穷举一遍：全部满足就是“已穷举通过”，否则给出一条从初始状态出发的最短反例，页面上可以一步步重放。

```jsonc
// 状态机：声明规则会用到的变量。取值必须是有限的几个，init 是初值。
{ "id": "sm:order", "kind": "machine", "attrs": { "vars": [
  { "name": "paid", "label": "已收款", "values": [false, true], "init": false },
  { "name": "retries", "values": [0, 1, 2, 3], "init": 0 }
] } }
// 流转：guard 不成立就走不了；effect 写走完后变量变成什么（字符串是表达式，其他是字面值）。
{ "kind": "transition", "from": "st:packing", "to": "st:shipped", "attrs": { "guard": "paid", "effect": { "shipped": true, "retries": "retries + 1" } } }
// 规则
{ "id": "inv:pay-before-ship", "name": "没收到钱的订单不能发货", "kind": "safety", "scope": "sm:order",
  "expr": "state == '已发货' => paid", "source": { "file": "…", "line": 22 }, "origin": "observed" }
```

| `kind` | 含义 | `expr` |
| --- | --- | --- |
| `safety` | 任何走得到的情况下 `expr` 都成立 | 必填 |
| `deadlock` | 不会走到一个既不是终态、又没有任何流转可走的情况 | 不用写 |
| `liveness` | 无论走到哪，都还到得了目标 | 目标；不写就是“到达某个终态” |

表达式只有这些写法：变量名、`state`（当前状态的 `name`）、数字、`true` / `false`、`'字符串'`，以及 `== != < <= > >=`、`+ -`、`! && ||`、`=>`（如果…那么…）和括号。变量名用英文标识符。

诚实规则：

- 规则必须有出处：测试断言、注释、文档或代码里的校验。凭感觉认为“应该如此”的写 `origin: "inferred"`。
- 规则用到了状态机没有声明的变量时，结果是“未检查”并说明缺什么，不会算通过。
- 穷举有上限（默认 20000 种情况）。碰到上限同样是“未检查”，不会算通过。
- 走出了变量声明的取值范围会被当成一条反例报告。
- `liveness` 检查的是“目标始终到得了”，不考虑“可以无限绕圈”。需要公平性、更大范围或多个状态机并发时，用 `node scripts/export-tla.cjs` 导出 TLA+ 交给 TLC。

## 范式

范式是“一包现成的规则”。声明了范式和角色，Atlas 就逐条检查：**已对齐**、**有违反**（列出具体的依赖或产物）或**未检查**（写明缺什么）。没有总分。

```jsonc
// 角色来自一套分层：成员就是 layer 属于这套分层的实体，先后顺序按 layers[].order
{ "id": "pd:layered", "paradigm": "layered", "scheme": "arch", "source": { "file": "docs/architecture.md", "line": 12 }, "origin": "observed" }
// 或者直接列出角色 → 实体
{ "id": "pd:pipeline", "paradigm": "medallion", "roles": { "bronze": ["file:collect.cjs", "data:raw"], "silver": ["file:merge.cjs", "data:graph"], "gold": ["file:build.cjs", "data:html"] }, "source": { "file": "README.md", "line": 30 }, "origin": "observed" }
```

实体内部的关系算在它头上：角色标在模块上时，模块里文件之间的依赖也会被检查。

| `paradigm` | 角色 | 检查的规则 | 需要的数据 |
| --- | --- | --- | --- |
| `medallion` 奖牌架构 | `bronze`、`silver`、`gold`，成员是任务和 `dataset` | 数据只往下游流；金层不直接碰铜层；进银层先校验；银层和金层的产物记得来源；银层不丢上游的数据；银层不无声改写实测值 | `reads` / `writes`，以及上表里的 `attrs` |
| `layered` 分层架构 | 一套分层，`order` 小的在上 | 只向下依赖；不越层（需要 `layers[].allow`）；没有循环依赖 | 成员之间的 `depends` |
| `onion` 洋葱 / 六边形 | 一套分层，`order` 为 0 的是内核 | 内核不认识外层；依赖一律指向里面；外面只经适配层进来（需要 `allow`）；没有循环依赖 | 成员之间的 `depends` |
| `machine` 状态机规范 | `machine`：一个或多个状态机 | 标出起点和终点；每个状态进得去出得来；每个状态对每种事件都有交代；带着规则且每条都有结论 | 状态机数据，见“规则”一节 |

诚实规则：

- 只声明项目自己说过的范式（架构文档、README、目录约定、lint 规则），`source` 指向那句话。是你的判断就写 `origin: "inferred"`。
- 角色不靠名字猜。标不准的成员不要标。
- 规则需要的属性没写时结果是“未检查”，不会算对齐。属性要如实写：读代码确认写入前有没有校验，而不是为了通过写 `true`。
- 属于某条范式规则的检测器发现（越层、循环依赖、死状态等）会并到那条规则下面，不再单独列一遍。

## 仿真

带 `attrs.vars`、`attrs.guard`、`attrs.effect` 的状态机就是一份可执行的模型。页面上可以点当前能做的动作一步步走，前提不满足的动作会说明差什么，违反的规则当场标红；反例重放是把出事路径预先装进去。
`node scripts/simulate.cjs <图谱> <状态机 id> -o <名称>.sim.html` 导出只含这一块功能的独立页面。仿真的是模型，不是真实代码。

## 流

每个主题都是同一条管线上的一条流：采集（铜）→ 并入图谱（银）→ 得出结论（金）。内核的 `streams(graph)` 给出七条流各走到了哪一格，空着的一格就是这条流在这个项目里停下的地方。

| 流 | 铜 · 采集 | 银 · 图谱 | 金 · 结论 |
| --- | --- | --- | --- |
| 结构 | 文件、引用 | 模块、分层、范式声明 | 循环、越层、波及面、范式对齐 |
| 行为 | 状态、流转、分支步骤、规则表 | 状态机、规则 | 穷举结果、仿真 |
| 性能 | 轨迹、循环写法疑点 | 步骤的 `at` | N+1、可并行、最慢的一步 |
| 复杂度 | 函数度量、改动历史 | 度量 | 改动成本 |
| 测试 | 测试文件、用例数、覆盖率报告 | `verifies` | 没保护的地带、没钉住的规则、测试清单 |
| 依赖 | 清单文件、引用 | `package`、`uses` | 没用的库、没声明的库、造轮子、换库成本 |
| 验收 | `goals`、`scenarios` | 每条结论的验收条件 | 已达成 / 未达成 / 无法判定 |

加一个新主题就是加一条流，不是加一个板块。

## 测试

**谁验证谁**：`verifies` 关系，从测试文件指向它验证的对象。

- 脚本写的：测试文件引用了哪个代码文件（含只做转发的文件背后的那些，`attrs.via` 记下经过谁）。这只说明“引用了”，不说明“测到了”。
- 你写的：读测试后，从测试文件指向状态机，`source` 写用例所在的行，`attrs` 写明它验证了什么：

```jsonc
{ "id": "ver:order.test:pay-before-ship", "kind": "verifies", "from": "file:tests/order.test.ts", "to": "sm:order",
  "attrs": { "case": "没付款的订单不能备货",
             "rules": ["inv:order:pay-before-ship"],     // 它钉住的规则
             "transitions": ["tr:created>paid:pay-ok"],  // 它走过的流转
             "rejects": ["tr:paid>packing:pack"],        // 它确认会被拒绝的流转
             "scenarios": ["sc:order:happy-path"] },     // 它对应的验收场景
  "source": { "file": "tests/order.test.ts", "line": 96 }, "origin": "observed" }
```

用例名或注释里直接写了规则，用 `observed`；是你读懂后判断的，用 `inferred`。找不到对应的测试就不写。

**覆盖率**只从仓库里已有的报告读（`coverage/lcov.info`、`lcov.info`、`coverage/coverage-final.json`、`coverage.xml`），Atlas 不运行测试。写了 `metrics.coverage` 就必须有 `attrs.coverageFrom`。

**证据阶梯**：每条结论的 `proof.level` 说明它被带到了哪一步，页面上只显示这一个标记。

| 级 | 名称 | 含义 |
| --- | --- | --- |
| 0 | 未检查 | 缺数据 |
| 1 | 仅推断 | 你的判断，或按写法找到的疑点 |
| 2 | 由图谱算出 / 模型里穷举过 / 在模型里走过 | 检测器、规则检查器、场景重放的结果。说的是图谱和模型，不是代码 |
| 3 | 有测试钉住 | 有 `verifies` 标明某条测试在验证这条规则或场景 |
| 4 | 运行中实测到 | 数字来自一条 `measured: true` 的轨迹 |

**测试清单**：`node scripts/tests.cjs <图谱> [状态机 id]` 从状态机的模型算出该写哪些测试——每条流转至少走一次的最少路径、每个前提条件被拒绝的一次、每个反例一条回归路径。输出是与测试框架无关的步骤；已有 `verifies` 覆盖到的条目会划掉。它不生成可运行的测试代码。

## 依赖

`collect.cjs` 读清单文件（`package.json`、`package-lock.json`、`requirements.txt`、`pyproject.toml`）和代码里的引用，写出 `package` 实体和 `uses` 关系（文件 → 库，`attrs.count` 是引用处数）。仓库根目录有 `npm-outdated.json`、`npm-audit.json` 时读进 `attrs.latest`、`attrs.advisory`。脚本不联网。

“声明了没用”“用了没声明”只对 npm 判断：Python 的包名和引用名经常不一致。子目录有自己的 `package.json` 时，由它为该目录下的文件声明。

**造轮子**是疑点（`attrs.suspects` 里 `kind: "wheel"`，带 `what`，项目已经装了能提供它的库时带 `have`），按函数名和写法找到，没有数字，不参与排名。读代码后：

- 真是通用件：写一条同 `detector: "reinvented"`、同 `targets` 的发现，`confirmed: true`，`why` 里写明换成哪个库、依据（给出该库文档的链接）和有几处调用；`gain` 用 `unit: "reuse"`（可删行数）、`basis: "estimated"`。
- 有意自己写（零依赖、体积、行为有差别）：同样写一条，`severity` 用 `info`，`why` 里写理由。

推荐用哪个库是你的判断，标为推断。不要凭印象评价一个库的好坏；说不出依据就不推荐。

## 验收

**验收条件**：每条待处理的结论带 `accept`，一句可判定的话，由内核按问题类型给出（例如“复杂度低于 15”“反例不再走得通，并且有一条回归测试钉住它”）。

**验收场景** `scenarios`：一条需求的可执行版本。`steps` 是动作名（流转的 `label`），`expect` 用和规则相同的表达式语法，`given` 写和初始值不同的起点。每次运行在模型上重放，结果是通过、不通过（走完了，条件不成立）、走不通（某一步没有这个动作或前提不满足）或未检查。出处写需求文档或 issue；没有出处的不收。页面的仿真条可以把走过的路径复制成场景片段。

**目标** `goals`：这次改动要解决哪几条结论（`claim` 是结论的 id，用 `query.cjs <对象> accept --json` 查）。

**基线**：先普通运行，再修改后检查。首次 `--check` 没有同一项目基线时非零退出，不声称验收通过。

**判定**：`atlas.cjs --check` 用 `acceptance()` 对上一次待处理的每条结论（声明了目标就只对目标）给出：

- 已达成：结论不再出现，或已通过。
- 未达成：仍然成立；或规则的反例走不通了，但还没有回归测试钉住它。
- 无法判定：现在是未检查；或它是在某条轨迹上测到的，而这次没有采集那条轨迹；或原规则/测试/实测结论被删除而不是验证通过。

三条总闸任何一条不过，`--check` 都以非零退出：新增了违反、有规则从通过变成未检查、有结论的证据降级（原来有测试钉住或有实测，现在没有了）。

## 对象的档案

页面上每个对象一页档案，由内核的 `dossier(graph, id)` 算出，四块内容，没有数据的整块不出现：

1. 几句先要知道的事：有没有问题、被谁用、改它波及多少、请求里占多少时间。
2. 一张全景图：谁在用它、它里面有什么、它用了谁、它读写的数据，跨所有关系种类。
3. 经过它的事：带 `at` 的轨迹步骤、`represents` 到它的参与方，以及它里面的状态机、函数流程和规则表。
4. 改它之前：波及范围（按远近）、谁在保护它（引用它的测试、覆盖率、没被测试钉住的规则）、必须守住的规则、它依赖的库、改得最勤的文件、常和它一起改的文件。

库也是可以打开的对象：谁在用它、用在哪、换掉它波及多少。别的对象的全景图上不画库，只在“它依赖的库”里列出。

字段、步骤、状态、事件、文件、参与方不单独成页：打开它们会进入所属对象的档案，并把它标出来。

**搭桥**：采集时没说“属于谁”的类、函数、状态机、文件、页面和规则表，内核按出处文件的路径归到模块或文件里（同一个文件，或文件位于模块目录下）。只认路径，不认名字；数据表、数据产物和部署的服务不参与。这些归属每次由图谱现算，不写回图谱，页面上标为“按文件路径推出”。所以 `source.file` 要写相对仓库根目录的真实路径，模块的 `source.file` 写它的目录（或目录下的入口文件）。

## 查询与差异

`node scripts/query.cjs <图谱> <对象 id 或文件路径> [about|impact|rules|model|accept|tests|deps] [--json]` 让编程助手在改代码前问图谱。按文件路径查时，用 `source.file` 找到对应的对象。

- `about`：和页面上的档案同源——先要知道的几件事、位置、分层、在范式里的角色、它用到的和用到它的（带关系种类与出处）、经过它的请求和耗时、落在它身上的结论。
- `impact`：沿 `depends`、`reads`、`writes`、`references`、`navigates`、`calls`、`hosts` 反向走，列出改它会波及的对象和距离。
- `rules`：落在它身上的规则、范式要求和问题，各自的状态。
- `model`：状态机的状态、变量、动作、前提和变量修改。
- `accept`：它身上每条待处理的结论怎样算修好。
- `tests`：谁在保护它；对状态机还给出按模型算出的测试清单。
- `deps`：它直接用到的库。

两份图谱的差异只看五件事：新增的违反、修好的违反、从通过变成未检查的规则、证据降级的结论、对象和关系的增减。函数的 id 不带行号（同名的第二个起加 `~2`），所以上面的代码增删不会让一个问题看起来像“修好一个、新增一个”。

## 每种图需要什么

| 图 | 需要 |
| --- | --- |
| 依赖图、依赖矩阵 | 至少两个 `module` 和它们之间的 `depends` |
| 同心环图 | `class` 实体带 `layer`，以及 `depends` |
| 服务拓扑图、爆炸半径图 | `service` 实体和 `depends` |
| 树图（代码量） | `file` 实体带 `metrics.loc` |
| 分支流程图 | `function` 下的 `step` 和 `flow` |
| 决策表 | `tables` |
| 状态流转图 | `machine`、`state`、`transition` |
| 状态 × 事件矩阵 | 另需 `event`，流转带 `attrs.event` |
| 时序图 / 调用瀑布图 / 火焰图 | 对应种类的轨迹 |
| 表关系图 | `table`、`column`、`references` |
| 角色 × 资源矩阵 | `role`、`action`、`grants` |
| 改动频率 × 复杂度散点 | `file` 带 `metrics.churn` 和 `metrics.complexity` |
| 共同修改弦图 | `cochange` 关系 |
| 路由地图 | `route` 和 `navigates` |
| 范式的角色分层图 | 声明过的 `paradigms`（自动出现在目录的“范式对齐”里） |

## 检测器

检测器只看图谱，结果可重复。`detector` 名称用于在 `findings` 里给它写解读。

| `detector` | 条件 |
| --- | --- |
| `cycle` | `depends` 成环（同一种实体内，忽略 `typeOnly`） |
| `layer` | `depends` 指向了 `allow` 之外的分层 |
| `hub` | 一个模块被 40% 以上（且不少于 5 个）的非辅助模块依赖 |
| `island` | 模块或数据表与同类没有任何关联 |
| `dead-state` | 状态有进无出，且不是 `final` |
| `unreachable-state` | 状态没有入口，且不是 `initial` |
| `state-gap` | 状态 × 事件既没有流转也没有 `ignores` |
| `rule-conflict` / `rule-duplicate` / `rule-gap` | 规则重叠但结果不同 / 完全相同 / 有条件组合没被覆盖 |
| `repeated-call` | 同一父步骤下同名步骤出现 5 次以上 |
| `slow-step` | 单个叶子步骤占整条轨迹 30% 以上 |
| `fk-no-index` | 外键列没有 `indexed` |
| `hotspot` | 非测试文件的改动次数和复杂度都达到全项目最大值的 60% |
| `hidden-coupling` | 一起修改 10 次以上却互不引用 |
| `route-guard` | 上级路由有保护，本路由没有或不一致 |
| `route-orphan` | 有上级却没有任何页面链接到它 |
| `spof` | 单实例服务被一半以上的服务直接或间接依赖 |
| `complex-function` | 函数的复杂度 ≥ 15、嵌套 ≥ 5 层或长度 ≥ 80 行（不含测试和辅助模块） |
| `n-plus-one` | 函数或文件带 `loop-query` / `loop-await` 疑点，且没有轨迹证实。**疑点**，状态是“仅推断” |
| `serial-calls` | 请求轨迹里同一父步骤下 3 步以上首尾相接，并行可省 20% 以上。**疑点**（看不出是否互相依赖） |
| `quadratic` | 函数或文件带 `nested-loop` / `loop-linear-scan` / `loop-sort` 疑点。**疑点** |
| `duplicate` | `duplicates` 关系不少于 8 行 |
| `dead-file` | 文件带 `attrs.unreferenced`。**疑点**（可能被动态加载） |
| `shotgun` | 一个文件经常和 3 个以上别的模块里的文件一起改 |
| `unstable-dependency` | 被 2 个以上模块依赖的模块，依赖了一个更不稳定、改得更勤的模块 |
| `god-file` | 文件不少于 300 行且被 8 个以上文件依赖 |
| `deep-chain` | 模块依赖链达到 6 层 |
| `untested-hotspot` | 复杂度 ≥ 15 且有改动记录的文件，没有任何 `verifies` 指向它，覆盖率也不大于 0。只在图谱里有 `verifies` 时判断 |
| `uncovered-function` | 复杂度 ≥ 15 的函数，覆盖率报告里是 0 |
| `skipped-tests` | 测试文件的 `metrics.skipped` 大于 0 |
| `unpinned-rule` | 状态机有规则已穷举通过，却没有 `verifies` 的 `attrs.rules` 指到它 |
| `unregressed-counterexample` | 规则有反例，却没有测试指到它 |
| `untested-transition` | 状态机有流转不在任何 `verifies` 的 `attrs.transitions` 里 |
| `unused-dependency` | 运行时依赖在清单里，却没有 `uses` 指向它。**疑点**（可能被配置或命令行用到） |
| `undeclared-dependency` | 被 `uses` 指向，`attrs.declared` 是 `false` |
| `duplicate-version` | `attrs.versions` 多于一个 |
| `thin-usage` | 运行时依赖的引用处不超过 2 处。**疑点** |
| `scattered-dependency` | 一个库被 8 个以上文件、3 个以上模块直接引用 |
| `reinvented` | 函数或文件带 `wheel` 疑点。**疑点** |

阈值集中在内核的 `THRESHOLDS`，图谱可以在 `meta.thresholds` 里覆盖其中任何一项（例如 `{ "complexity": 25 }`）。

## 度量与收益

**函数级度量**（`collect.cjs` 采集，JS / TS / Python）：`function` 实体的 `metrics: { loc, complexity, depth, params }`。只有值得单独看的函数才成为实体（复杂度 ≥ 10、≥ 50 行、嵌套 ≥ 4 层，或带疑点）；其余的记在文件的 `metrics.functions`、`maxComplexity`、`maxDepth` 上。

**疑点** `attrs.suspects: [{ kind, line }]`，写在函数上（不属于任何函数的写在文件上）：

| `kind` | 写法 |
| --- | --- |
| `loop-query` | 循环或 `map / forEach` 回调里发起数据库、ORM 或 HTTP 调用 |
| `loop-await` | `for / while / forEach` 里逐个 `await` |
| `nested-loop` | 循环里又有循环 |
| `loop-linear-scan` | 循环里对集合做 `find / filter / includes / indexOf` 之类的线性查找 |
| `loop-sort` | 循环里排序 |

疑点是按文本规则找的，不是证明：它不知道循环多少次、集合多大。所以由它产生的结论状态是“仅推断”，没有收益数字。两种办法把它变成事实：

- **轨迹证实**：有一条轨迹在同一个对象里（步骤的 `at`）出现了重复调用，`repeated-call` 就会带上实测的毫秒数，并把代码行号列进出处，不再单独报疑点。
- **你来确认**：读过代码后在 `findings` 里写一条同 `detector`、同 `targets` 的发现，加上 `"confirmed": true`，在 `why` 里写明数据规模的依据；可以给一个 `gain`，`basis` 用 `estimated`。

**收益与代价**：发现可以带

- `gain: { value, unit, basis, text }`——修它换来什么。`unit` 是 `ms`（每次请求省的时间）、`change`（复杂度 × 改动次数）、`lines`（可删或可合并的行数）、`objects`（牵连的对象数）之一；`text` 是给人看的那句话。
- `basis` 必填：`measured`（实测，必须用 `gain.trace` 指向一条 `measured: true` 的轨迹，否则校验不通过）、`computed`（由代码和提交历史算出）、`estimated`（估计）。`gain.upper: true` 表示这是上限。
- `effort: { files, lines }`——要动多少。

`ledger(graph)` 把带数字的未解决结论按单位分组，组内实测在前，再按“每动一行换来多少”排序；不同单位不合成一个分数。没有数字的性能疑点单列。页面首页、`query.cjs --top` 和 `atlas.cjs` 的摘要用的是同一份。
