<h1 align="center">Atlas</h1>
<h3 align="center">让你的编程助手把仓库画成一张全景。得到一个离线网页：项目怎么运转，先修哪里最划算。</h3>

<p align="center"><img src="docs/assets/atlas-home.png" alt="Atlas 项目全景：左边是模块，中间是先做哪个最划算，右边是结论" width="960" /></p>

<p align="center">
  一个 agent skill · 一个自包含的 HTML 文件 · 不要账号、不要服务器、不要依赖<br/>
  <a href="#start"><strong>开始使用</strong></a> &nbsp;·&nbsp;
  <a href="#what-you-get"><strong>你会得到什么</strong></a> &nbsp;·&nbsp;
  <a href="#atlas-and-archify"><strong>Atlas 与 Archify</strong></a> &nbsp;·&nbsp;
  <a href="./README.md"><strong>English</strong></a>
</p>

<a id="start"></a>

## 安装，然后开口

**1. 安装。** 把这句话发给你的助手：

```text
Install Atlas for me by reading https://raw.githubusercontent.com/<owner>/atlas/main/llms.txt
```

或者自己装（`cursor`、`codex`、`claude-code`、`opencode`、`github-copilot`）：

```bash
npx -y skills@latest add <owner>/atlas --skill atlas --agent claude-code --global --copy --yes
```

**2. 开口。** 打开你的项目，发送：

```text
用 Atlas 画出这个仓库的全景，告诉我先修什么最划算。
```

你会得到 `atlas-output/atlas.html`，双击打开。

**3. 接着问。** 在同一个对话里：

```text
用 Atlas：下单为什么慢？把 N+1 查询找出来。
用 Atlas：改 src/orders/service.ts 会影响到谁？
用 Atlas：哪些高风险代码没有测试保护？
用 Atlas：哪里在重复造已经装了的库的轮子？
用 Atlas：退款的 bug 我修了，验一下是不是真的修好了。
```

<a id="what-you-get"></a>

## 你会得到什么

| 每个对象是一份档案 | 行为可以自己走一遍 |
|---|---|
| ![一个模块的页面：谁在用它、里面有什么、它用了谁、读写哪些数据](docs/assets/atlas-dossier.png) | ![一步步走订单状态机，每一步都检查规则](docs/assets/atlas-machine.png) |
| 谁在用它、里面有什么、它碰了什么、改它会波及谁。 | 自己走一遍状态机；被打破的规则可以按反例重放。 |

- **先修什么，用真实单位说话。** 省多少毫秒、改动成本、可删多少行、波及多少对象。每个数字都标明是实测、算出还是疑似。
- **性能与成本。** N+1 查询、可以并行的串行调用、嵌套循环和高成本算法，带文件和行号。
- **测试即保护。** 哪些规则和高风险代码有测试钉住，哪些只是看起来安全。
- **依赖。** 没用到的、重复的、散落各处的库，以及已装的库本可以替代的手写代码。
- **修好才算修好。** 每条问题都写明怎样算修好；改完后一条命令判定，变差了就失败。
- **不说没根据的话。** 每条事实都指向源文件。没有数据就是"不知道"，不是"没问题"。

<a id="atlas-and-archify"></a>

## Atlas 与 Archify

Atlas 有意照搬 [Archify](https://github.com/tt-a1i/archify) 的使用流程：装一个 skill，说一句话，拿到一个离线 HTML。它是独立项目，在工程排查上做得更深，在展示形式上做得更窄。

| | Archify | Atlas |
|---|---|---|
| 安装与使用 | 给助手一句话 | 一样 |
| 产出 | 每张图或每个回答一个离线 HTML | 整个仓库一个离线 HTML |
| 入口 | 选图的种类 | 选对象，合适的图自己出来 |
| 诊断 | 循环依赖、耦合、热点、越层 | 以上全部，加 N+1、算法成本、重复代码、死代码、测试缺口、依赖，按收益排队 |
| 行为 | 生命周期图、流程图 | 可运行的状态机模型、规则检查、反例 |
| 修完之后 | — | 验收检查，以退出码表态 |
| 按描述画图、讲解页、故事视频、PR 讲解 | 有 | 没有 |

[完整对比与边界](atlas/references/archify.md)

<details>
<summary><strong>不用助手直接跑</strong></summary>

需要 Node.js 22 或更新版本。在本仓库目录下：

```bash
node atlas/scripts/atlas.cjs /path/to/project --out /path/to/project/atlas-output
node atlas/scripts/query.cjs /path/to/project/atlas-output/atlas.graph.json --top
node atlas/scripts/atlas.cjs doctor
```

先看自带的虚构项目：

```bash
node atlas/scripts/build.cjs atlas/examples/shopcore.graph.json -o atlas-demo.html
```

没有 `npx` 时，把 `atlas/` 文件夹复制到助手的 skills 目录即可。

</details>

<details>
<summary><strong>它会写哪些文件</strong></summary>

| 文件 | 是什么 |
|---|---|
| `atlas-output/atlas.html` | 页面。自包含，离线可用。 |
| `atlas-output/atlas.graph.json` | 校验合格的项目图谱，其余一切都从它读。 |
| `atlas-output/atlas.collected.json` | 脚本数出来的事实。 |
| `atlas.agent.json` | 助手读代码后补充的事实。要改就改它，不要改生成的文件。 |

</details>

<details>
<summary><strong>边界</strong></summary>

- 引用分析覆盖 JavaScript、TypeScript 和 Python；其他语言只做到文件一级。
- Atlas 不运行你的代码、测试或构建，也不联网。耗时和覆盖率只来自仓库里已有的轨迹和报告。
- 静态找出的 N+1、成本、死代码和造轮子都是疑点，要助手读源码确认。
- 规则检查和仿真针对的是代码的模型，不是代码本身。
- 页面里的文字目前是中文。
- 图谱可能暴露私有路径和架构，分享前先看一遍。

</details>

<details>
<summary><strong>开发</strong></summary>

```bash
node --test tests/cli-e2e.test.cjs tests/skill.test.cjs
bun install && bunx vitest run --maxWorkers=2
python3 tests/offline-e2e.py
```

`atlas/` 就是安装后的 skill 本身。[贡献](CONTRIBUTING.md) · [验证过什么](docs/acceptance.md) · [图谱格式](atlas/references/graph.md) · [安全](SECURITY.md) · [第三方声明](atlas/THIRD_PARTY.md)

</details>

[MIT License](LICENSE)
