<h1 align="center">Atlas</h1>
<h3 align="center">Ask your agent to map a repository. Get one offline page that shows how it works and what is worth fixing first.</h3>

<p align="center"><img src="docs/assets/atlas-home.png" alt="Atlas panorama of a repository: modules on the left, what to fix first in the middle, conclusions on the right" width="960" /></p>

<p align="center">
  An agent skill · one self-contained HTML file · no account, no server, no dependencies<br/>
  <a href="#start"><strong>Get started</strong></a> &nbsp;·&nbsp;
  <a href="#what-you-get"><strong>What you get</strong></a> &nbsp;·&nbsp;
  <a href="#atlas-and-archify"><strong>Atlas and Archify</strong></a> &nbsp;·&nbsp;
  <a href="./README_ZH.md"><strong>简体中文</strong></a>
</p>

<a id="start"></a>

## Install, then ask

**1. Install.** Paste this to your agent:

```text
Install Atlas for me by reading https://raw.githubusercontent.com/<owner>/atlas/main/llms.txt
```

Or run the installer yourself (`cursor`, `codex`, `claude-code`, `opencode`, `github-copilot`):

```bash
npx -y skills@latest add <owner>/atlas --skill atlas --agent claude-code --global --copy --yes
```

**2. Ask.** Open your project and send:

```text
Use Atlas to map this repository and tell me what is worth fixing first.
```

You get `atlas-output/atlas.html`. Double-click it.

**3. Keep going.** Stay in the same chat:

```text
Use Atlas: why is checkout slow? Show me the N+1 queries.
Use Atlas: what breaks if I change src/orders/service.ts?
Use Atlas: which risky code has no test protecting it?
Use Atlas: where are we reinventing a library we already have?
Use Atlas: I fixed the refund bug. Verify it is really done.
```

<a id="what-you-get"></a>

## What you get

| Every object is a dossier | Behaviour you can step through |
|---|---|
| ![A module's page: who uses it, what is inside, what it uses, the data it reads and writes](docs/assets/atlas-dossier.png) | ![An order state machine being stepped through, with rules checked at every step](docs/assets/atlas-machine.png) |
| Who uses it, what is inside, what it touches, and what a change reaches. | Walk a state machine yourself; broken rules replay as counterexamples. |

- **What to fix first, in real units.** Milliseconds saved, change cost, deletable lines, blast radius. Each number says whether it was measured, computed or only suspected.
- **Performance and cost.** N+1 queries, serial calls that could run in parallel, nested loops and costly algorithms, with file and line.
- **Tests as protection.** Which rules and risky code have a test pinning them, and which only look safe.
- **Dependencies.** Unused, duplicated and scattered libraries, and hand-written code a library you already have would replace.
- **Done means done.** Every finding states how it counts as fixed; one command checks it after your change and fails if anything got worse.
- **Honest by construction.** Every fact points at a source file. No data means "unknown", never "fine".

<a id="atlas-and-archify"></a>

## Atlas and Archify

Atlas follows [Archify](https://github.com/tt-a1i/archify)'s flow on purpose: install a skill, say one sentence, get an offline HTML file. It is an independent project that goes deeper on engineering and narrower on presentation.

| | Archify | Atlas |
|---|---|---|
| Install and ask | One line to your agent | Same |
| Output | One offline HTML per diagram or answer | One offline HTML for the whole repository |
| Entry point | Pick a diagram type | Pick an object; the right view follows |
| Diagnosis | Cycles, coupling, hotspots, layer breaks | Those, plus N+1, algorithm cost, duplication, dead code, test gaps, dependencies, ranked by gain |
| Behaviour | Lifecycle and workflow diagrams | Runnable state-machine models, rule checking, counterexamples |
| After a fix | — | Acceptance check with a pass or fail exit code |
| Diagrams from a description, explainer pages, story video, PR walkthroughs | Yes | No |

[Full comparison and its limits](atlas/references/archify.md)

<details>
<summary><strong>Use it without an agent</strong></summary>

Needs Node.js 22 or newer. From a checkout of this repository:

```bash
node atlas/scripts/atlas.cjs /path/to/project --out /path/to/project/atlas-output
node atlas/scripts/query.cjs /path/to/project/atlas-output/atlas.graph.json --top
node atlas/scripts/atlas.cjs doctor
```

Try the bundled fictional project first:

```bash
node atlas/scripts/build.cjs atlas/examples/shopcore.graph.json -o atlas-demo.html
```

Without `npx`, copy the `atlas/` folder into your agent's skills directory.

</details>

<details>
<summary><strong>Files it writes</strong></summary>

| File | What it is |
|---|---|
| `atlas-output/atlas.html` | The page. Self-contained, works offline. |
| `atlas-output/atlas.graph.json` | The validated project graph everything is read from. |
| `atlas-output/atlas.collected.json` | What the scripts counted. |
| `atlas.agent.json` | What your agent added after reading the code. Edit this, never the generated files. |

</details>

<details>
<summary><strong>Limits</strong></summary>

- Import analysis covers JavaScript, TypeScript and Python; other languages get file-level collection only.
- Atlas never runs your code, tests or builds and never uses the network. Timings and coverage come only from traces and reports already in the repository.
- Static N+1, cost, dead-code and reinvented-library hits are suspicions until your agent confirms them in source.
- Rule checking and simulation describe a model of the code, not the code itself.
- Labels inside the page are currently Chinese.
- A graph can reveal private paths and architecture. Review it before sharing.

</details>

<details>
<summary><strong>Development</strong></summary>

```bash
node --test tests/cli-e2e.test.cjs tests/skill.test.cjs
bun install && bunx vitest run --maxWorkers=2
python3 tests/offline-e2e.py
```

`atlas/` is the skill exactly as it is installed. [Contributing](CONTRIBUTING.md) · [What was verified](docs/acceptance.md) · [Graph format](atlas/references/graph.md) · [Security](SECURITY.md) · [Third-party notices](atlas/THIRD_PARTY.md)

</details>

[MIT License](LICENSE)
