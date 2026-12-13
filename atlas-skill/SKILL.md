---
name: atlas
description: 把一个代码仓库采集成一份固定结构的图谱（实体、关系、轨迹、规则表、规则、范式、发现），再投影成可交互的离线 HTML 图集：用图发现架构、性能、逻辑、状态机等问题，对照最佳范式逐条检查，并把一块功能编译成可以点着走的仿真原型。当用户说“用图看懂这个项目”“画出架构/依赖/状态机/调用链”“帮我找架构或逻辑问题”“对照某个架构范式检查”“给这块功能做个仿真原型”“生成 Atlas”时使用。
---

# Atlas：采集 → 统一图谱 → 任意投影

你要产出两样东西：`atlas.graph.json`（图谱）和 `atlas.html`（离线图集）。
图谱是唯一的事实来源，图只是它的投影，所以**不要直接画图，只管把图谱填对**。

## 三条不能破的规矩

1. **每一条都要有出处。** 实体、关系、轨迹、规则表、发现都必须带 `source.file`（最好带 `line`）。写不出出处的东西不要写进图谱。
2. **标明是读到的还是推断的。** `origin: "observed"` 表示你在代码里直接看到了；`"inferred"` 表示是你的推断。拿不准就写 `inferred`。
3. **耗时不许编。** 轨迹的 `measured` 只有在数据来自真实的性能日志、APM 或 profiler 输出时才是 `true`；按代码估出来的一律 `false`，界面会标注“估计值”。没有依据就不要写耗时轨迹。

能数出来的交给脚本，你只做需要读懂代码才能做的部分。

## 三层：铜、银、金

Atlas 自己按奖牌架构组织，数据只往一个方向流：

| 层 | 是什么 | 谁写 | 规矩 |
| --- | --- | --- | --- |
| 铜 · 原始采集 | `atlas.collected.json`、`atlas.agent.json` | `collect.cjs`、你 | 只追加事实，不互相改写 |
| 银 · 校验统一 | `atlas.graph.json` | `merge.cjs`（合并并校验）、`validate.cjs`（报告） | 不合格就不写；记录由哪些片段生成；脚本实测的值不被后来的片段无声改掉 |
| 金 · 给人看的结论 | `atlas.html`、仿真原型、TLA+ | `build.cjs`、`simulate.cjs`、`export-tla.cjs` | 只读银层，不直接读铜层，也不写回银层 |

想改结论，就回到铜层改片段再重新合并，不要手改 `atlas.graph.json` 或 `atlas.html`。

## 步骤

所有命令都在本技能目录下执行，`<repo>` 是目标仓库。

### 1. 脚本采集（盘点、结构、演进）

```bash
node scripts/collect.cjs <repo> -o <repo>/atlas.collected.json --days 365
```

它产出：文件和模块（实体）、引用关系（`depends`）、代码行数、复杂度、改动次数、经常一起修改的文件对（`cochange`）。
引用解析支持 JS/TS 和 Python；其他语言只有文件清单和度量，依赖关系要你在第 2 步手工补。
提交历史太少时调大 `--days`。读一下输出的摘要，确认模块划分合理。

### 2. 你来读代码，写 `atlas.agent.json`

按下面的清单逐项看；项目里没有的就跳过，**不要为了点亮某张图而硬凑**。
数据结构和每种图需要什么，见 `reference/graph.md`。

| 看什么 | 去哪找 | 写成什么 |
| --- | --- | --- |
| 分层 | 目录约定、架构文档、lint 规则 | `layers`，并给模块补上 `layer`。只有项目自己声明了“谁能依赖谁”时才写 `allow` |
| 服务与外部依赖 | 部署配置、docker-compose、客户端初始化 | `service` 实体和它们之间的 `depends`；单实例的写 `attrs.replicas: 1` |
| 状态机 | 状态枚举、reducer、状态流转表、工作流定义 | `machine` + `state` + `event` 实体，`transition` 关系（`attrs.event`），明确不处理的写 `ignores` |
| 架构范式与角色 | 架构文档、目录约定、README 里写明的“我们用某某架构” | `paradigms`：声明项目采用的范式，并把模块标到它的角色上。写法见 `reference/graph.md` 的“范式”一节。**项目没有明说就不写，不靠名字猜** |
| 数据管线 | 读写文件、表、队列的脚本和任务 | `dataset` 实体，以及任务到它们的 `reads` / `writes` 关系 |
| 状态机必须满足的规则 | 测试断言、注释、文档、代码里的校验 | 状态机上的 `attrs.vars`，流转上的 `attrs.guard` / `attrs.effect`，以及 `invariants`。写法见 `reference/graph.md` 的“规则”一节 |
| 关键函数的分支 | 最复杂或最常改的几个函数（看第 1 步的度量） | `function` + `step` 实体，`flow` 关系 |
| 业务规则 | 定价、运费、权限判断等成组的 if | `tables`（条件、规则、结果） |
| 数据表 | 迁移文件、ORM 模型、schema | `table` + `column` 实体，外键写 `references`，列上写 `attrs.pk` / `attrs.indexed` |
| 调用往来 | 一个关键流程里各方的先后调用 | `interaction` 轨迹 |
| 性能 | 性能日志、APM 导出、profiler 输出（有才做） | `request` / `profile` 轨迹，`measured: true` |
| 权限 | 角色定义、策略文件、路由守卫 | `role`、`action` 实体，`grants` 关系 |
| 页面 | 路由定义、导航链接 | `route` 实体（`parent`、`attrs.guard`），`navigates` 关系 |

想给脚本采集到的实体补信息（比如分层），在 `entities` 里只写 `id` 和要补的字段即可，合并时会叠加上去。

`meta` 写在这个文件里：`project`、`description`，可选 `repository`。

### 3. 合并并校验

```bash
node scripts/merge.cjs <repo>/atlas.collected.json <repo>/atlas.agent.json -o <repo>/atlas.graph.json
node scripts/validate.cjs <repo>/atlas.graph.json
```

合并结果不合格时 `merge.cjs` 不会写出文件，按报错修 `atlas.agent.json` 后重新合并，直到合格。
你的片段想改脚本实测的值（行数、改动次数、出处等）时，合并会保留实测值并报出冲突：确认是脚本错了，就去修脚本或它的参数，而不是在片段里盖掉。

### 4. 解读检测器的发现，补上你自己的发现

校验输出会列出检测器从图谱里直接算出的问题（循环依赖、越层、死状态、规则冲突、重复调用、热点文件等）。
这些问题的存在是确定的，但文字是通用的。对每一个：

- 打开出处读一下，确认它在这个项目里是不是真问题。
- 是：在 `findings` 里写一条**同样的 `detector`、至少重叠一个 `targets`** 的发现，给出针对这个项目的 `title`、`why`、`fix` 和准确的 `evidence`；可以调整 `severity`。
- 不是问题：改图谱而不是隐藏它（例如补上漏写的 `ignores`、把终态标成 `attrs.final`）。

检测器算不出来的语义问题（逻辑漏洞、不合理的设计）写成不带 `detector` 的发现，`origin` 用 `inferred`，并在 `why` 里写清你的依据。
你写了 `detector` 而检测器没有算出来的发现，校验会给出警告：要么图谱缺了支撑它的数据，要么它不成立。

### 5. 看规则的检查结果

校验输出里有一段“规则”，每条是三种结果之一：

- **已穷举通过**：所有走得到的情况都满足。
- **有反例**：给出了从初始状态出发的最短路径。先打开出处确认反例里每一步流转在代码里真的走得通；走不通说明图谱漏了前提条件，补上 `attrs.guard` 后重跑。确认是真问题，就在规则上补 `why` 和 `fix`。
- **未检查**：按提示补齐变量或流转数据；补不出来就保持未检查，不要为了通过去改规则。

状态机一条规则都没有时会被列出来。只写在代码或文档里找得到依据的规则，没有就留空。
需要更大范围、公平性或多个状态机并发时：`node scripts/export-tla.cjs <repo>/atlas.graph.json <状态机 id> -o <名称>.tla`，交给 TLC 运行。

### 6. 看范式对齐结果

校验输出里有一段“范式对齐”，每个声明过的范式下面一条规则一行：**已对齐**（检查了全部相关的依赖或数据流）、**有违反**（列出具体是哪条依赖、哪个产物）、**未检查**（写明缺什么数据）。

- 有违反：打开出处确认。是真问题就保留；是角色标错了就改 `paradigms` 里的角色。
- 未检查：按提示补数据；补不出来就保持未检查。
- “还可对照”列出的是项目有数据、但你没有声明角色的范式。只有在项目自己的文档或约定里找得到依据时才去声明。

不要给出“对齐了百分之多少”这样的总分，逐条汇报通过和违反。

### 7. 出图

```bash
node scripts/build.cjs <repo>/atlas.graph.json -o <repo>/atlas.html
```

可以一次传多份图谱，页面里能切换。

带变量和前提条件的状态机，在页面上可以直接仿真：点当前能做的动作往前走一步，看变量怎么变、哪条规则在这一步被违反。
要把某一块功能单独发给别人确认行为：

```bash
node scripts/simulate.cjs <repo>/atlas.graph.json <状态机 id> -o <名称>.sim.html
```

仿真的是图谱里的模型，不是真实代码。用户想仿真的功能还没有状态机数据时，先回到第 2 步把它的状态、动作、前提和变量修改采集出来，不要凭空编一个。

### 8. 向用户汇报

说清楚六件事：哪些规则已穷举通过、哪些有反例（附路径）、哪些未检查及原因；每个范式逐条的对齐、违反和未检查；能出哪些图、哪些功能可以仿真；最严重的几个发现和出处；哪些是检测器算出的、哪些是你的推断；哪些图因为缺什么数据出不了。
不要把估计值说成实测，不要把推断说成事实，不要把“未检查”说成通过，不要把仿真说成真实运行。

## 文件

- `scripts/collect.cjs`：脚本采集。
- `scripts/merge.cjs`：合并片段，校验合格才写出，并记录来源。
- `scripts/validate.cjs`：校验、运行检测器、规则检查和范式对齐、报告可出的图。
- `scripts/simulate.cjs`：把一个状态机导出成独立的仿真原型页面。
- `scripts/export-tla.cjs`：把状态机和规则导出成 TLA+。
- `scripts/build.cjs`：生成离线 HTML。
- `lib/core.cjs`：图谱校验、合并、检测器、规则检查、范式对齐、仿真器、投影与排布（页面和脚本共用）。
- `reference/graph.md`：图谱结构，以及每种图需要的数据。
- `schema/atlas.graph.schema.json`：结构定义。
- `examples/`：`shopcore.graph.json`（虚构示例，覆盖最全）、`zustand.agent.json` 与 `zustand.graph.json`（真实项目的 agent 片段与合并结果）、`atlas.agent.json` 与 `atlas.graph.json`（本技能包采集自己，对照奖牌架构）。
