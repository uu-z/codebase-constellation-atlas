# 图谱结构

一份图谱只有六类数据。图的种类再多，这个结构也不变。

```jsonc
{
  "meta": { "schema": "atlas.graph/2", "project": "名称", "description": "一句话", "commit": "可选", "synthetic": false },
  "layers":    [{ "id", "name", "scheme", "order", "allow": ["可依赖的分层 id"] }],
  "entities":  [{ "id", "kind", "name", "parent?", "layer?", "note?", "metrics?": {}, "attrs?": {}, "source": { "file", "line?" }, "origin" }],
  "relations": [{ "id", "kind", "from", "to", "label?", "attrs?": {}, "source", "origin" }],
  "traces":    [{ "id", "name", "kind", "measured", "unit?", "steps": [], "source", "origin" }],
  "tables":    [{ "id", "name", "outcome?", "conditions": [{ "id", "name", "values": [] }], "rules": [{ "id", "name?", "when": {}, "then", "source" }], "source", "origin" }],
  "invariants":[{ "id", "name", "kind": "safety | deadlock | liveness", "scope": "状态机 id", "expr?", "why?", "fix?", "source", "origin" }],
  "findings":  [{ "id", "severity", "category", "title", "why", "fix", "targets": [], "evidence": [{ "file", "line?", "note?" }], "origin", "detector?" }]
}
```

通用约定：

- 所有 `id` 在整份图谱里唯一（实体、关系、轨迹步骤、规则共用一个命名空间）。建议加前缀：`mod:`、`file:`、`st:`、`ev:`…
- `origin`：`observed`（直接读到）或 `inferred`（推断）。推断的节点和连线在图上画成虚线。
- `severity`：`critical`、`warn`、`info`。
- `targets` 可以是任何 id；指向“本该有却没有”的关系时用 `pair:<实体A>|<实体B>`（例如某个状态 × 事件的空格、某个角色 × 操作的空格）；指向规则表缺口时用校验器报告的 `gap:` id。
- `layers[].allow` 是这个分层允许依赖的其他分层。只有写了 `allow` 才会检查越层；同一 `scheme` 内的分层才互相比较。

## 实体与关系的种类

种类名是固定词汇，投影和检测器按它们取数据。可以使用下表之外的种类（自定义投影能看到），但不会点亮矩阵里的格子。

| 实体 `kind` | 说明 | 用到的字段 |
| --- | --- | --- |
| `module` | 模块（目录或包） | `layer`，`attrs.auxiliary`（测试、示例等，不参与孤岛和中心度判断） |
| `file` | 源文件 | `parent`（所属模块），`metrics.loc` / `complexity` / `churn`，`attrs.test` |
| `class` | 类或核心对象 | `layer`（同心环分层） |
| `service` | 运行时服务、外部系统 | `attrs.replicas`（1 表示单实例），`note` |
| `machine` / `state` / `event` | 状态机及其状态、事件 | 状态和事件的 `parent` 是状态机；`attrs.initial`、`attrs.final`；状态机上可写 `attrs.vars`（见“规则”） |
| `function` / `step` | 函数及其内部步骤 | 步骤的 `parent` 是函数；`attrs.type`：`start`、`decision`、`action`、`end`；`attrs.missing` 表示代码里缺失的分支 |
| `table` / `column` | 数据表与字段 | 字段的 `parent` 是表；`attrs.pk`、`attrs.indexed` |
| `role` / `action` | 角色与可执行的操作 | |
| `route` | 页面路由 | `parent`（上级路由），`attrs.guard`（访问保护的名称） |
| `participant` | 时序图里的参与方 | |

| 关系 `kind` | 从 → 到 | 说明 |
| --- | --- | --- |
| `depends` | module→module、file→file、class→class、service→service | `attrs.typeOnly` 的不参与成环判断 |
| `transition` | state→state | `attrs.event` 写触发它的事件 id，`label` 写事件名；可选 `attrs.guard`（前提条件）和 `attrs.effect`（对变量的修改） |
| `ignores` | state→event | 明确声明“这个状态下忽略这个事件” |
| `flow` | step→step | `label` 写分支条件（是 / 否） |
| `references` | column→column | 外键 |
| `grants` | role→action | 授权 |
| `navigates` | route→route | 页面上有链接或跳转 |
| `cochange` | file→file | 经常在同一次提交里修改；`attrs.count`、`attrs.imports` |

## 轨迹

- `kind: "interaction"`：谁向谁发了什么。步骤 `{ id, from, to, label, reply? }`，`from` / `to` 是实体 id。→ 时序图。
- `kind: "request"`：一次请求的分段耗时。步骤 `{ id, label, start, dur, parent? }`。→ 调用瀑布图。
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
