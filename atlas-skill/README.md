# Atlas Agent Skill

An independent, engineering-focused enhanced alternative to Archify. A portable agent skill that turns a repository into an evidence-backed project graph and an offline panoramic workspace. Analyze architecture, N+1 suspects, complexity, dependencies, test gaps, state-machine models, and repair acceptance.

## Install once

Unzip the **agent-skill** release. It contains one ready-to-discover directory:

```text
atlas/
  SKILL.md
  scripts/
  lib/
  template/
  reference/
  schema/
  examples/
```

Place the whole `atlas` directory inside your agent's supported skill directory, or use the bundled installer:

```sh
node atlas/scripts/install.cjs --target "/path/to/your/agent/skills"
```

The target is the **parent directory**; the installer creates `<target>/atlas/SKILL.md`. It refuses an existing installation rather than overwriting it. No network, package manager, API keys, or website setup. Your agent must support SKILL.md discovery; reload its skills if necessary. This archive is not a marketplace listing or automatic activation in every agent platform.

## Use

From the project you want analyzed, tell your agent:

> Use Atlas to analyze this repository. Generate the offline project atlas, inspect the highest-value problems, enrich the graph from real code, and report testing and acceptance gaps. Do not invent measurements or run the project's code.

The skill resolves its bundled scripts independently of the project's working directory. It produces `atlas-output/atlas.html`, `atlas-output/atlas.graph.json`, and `atlas-output/atlas.collected.json`, and uses `atlas.agent.json` at the project root for agent-supplied facts. Double-click the HTML to browse offline.

## Manual fallback

Node.js **22 or 24** is required. Git is optional. From any working directory:

```sh
node "/installed/atlas/scripts/atlas.cjs" "/path/to/project" --out "/path/to/project/atlas-output"
```

No assistant is required for static collection; semantic models and confirmation require source reading. JS/TS/Python have automated import analysis; other supported file languages have limited static collection. CLI and offline-page labels currently remain Chinese; the skill entry point is English.

For a safe demo, use the bundled fictional fixture:

```sh
node atlas/scripts/build.cjs atlas/examples/shopcore.graph.json -o atlas-demo.html
```

## Limits

Scripts do not run the analyzed project's tests, builds, installation scripts, or code, and do not fetch remote data. They read existing reports. Static performance and wheel hits are suspicions; simulation and rule checking describe a model, not proof of real code. An empty stream is not a pass. Generated graphs may contain private paths or architecture; review before sharing.

Create a baseline before using `--check`. Checks fail on missing baselines, unmet/undecidable goals, new violations, weakened guarantees, and downgraded evidence.

[Skill workflow](SKILL.md) · [Schema reference](reference/graph.md) · [Verified boundaries](ACCEPTANCE.md) · [Third-party notices](THIRD_PARTY.md) · [MIT license](LICENSE)
