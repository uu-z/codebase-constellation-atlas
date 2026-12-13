# Atlas — the project's panoramic projection OS

**An engineering-focused, enhanced alternative to Archify, delivered as an agent skill.** Install once, ask your agent to understand a repository, and get a source-backed offline workspace—not a pile of separate diagrams.

One graph connects architecture, performance, complexity, tests, dependencies, model behavior, and repair acceptance. Atlas is independent of Archify; it extends the project-analysis loop, not every Archify feature. [Comparison and boundaries](atlas-skill/reference/archify.md).

## Install the agent skill

Download **atlas-agent-skill.zip** and extract it. It contains `atlas/SKILL.md` at the skill root, with all runtime scripts and references bundled.

Ask your agent:

> Install the Atlas skill from this extracted atlas directory into your supported skills directory. Then use Atlas to analyze the current repository, generate its offline panorama, inspect high-value problems, and report testing and acceptance gaps.

The included installer needs only Node.js **22 or 24**:

```sh
node atlas/scripts/install.cjs --target "/path/to/your/agent/skills"
```

Use the parent directory your agent recognizes; the installer creates `<target>/atlas` and refuses existing installations. Reload your agent's skills if needed. No npm installation, cloud account, API key, server or website is required. Git is optional.

This is a downloadable skill, not an already-published marketplace listing. Your agent must support SKILL.md discovery; we do not claim to have tested every agent host.

## One request, first result

From the project you want analyzed:

> Use Atlas to understand this repository. Generate the project panorama, inspect architecture, N+1 and complexity hotspots, dependencies and reinvented utilities, test gaps, and repair acceptance. Enrich the graph from real code; do not invent measurements or run the project's code.

The agent runs the bundled launcher, reads actual source for semantic facts, updates the graph, and returns **`atlas-output/atlas.html`**. Double-click it. Search an object, open its dossier, inspect who uses it, what flows through it, and what a change reaches. Runnable state-machine models can be simulated and counterexamples replayed.

Generated files:

- `atlas-output/atlas.collected.json`: bronze, static collection.
- `atlas.agent.json` at the project root: bronze, agent-supplied facts with sources.
- `atlas-output/atlas.graph.json`: validated silver graph.
- `atlas-output/atlas.html`: offline gold projection.

Do not edit generated conclusions. Update source-backed bronze fragments and rebuild.

## What is enhanced

- **Panoramic understanding:** a directory of project objects and cross-relation dossiers, not chart-type navigation.
- **High-value engineering work:** N+1 and algorithm-cost suspicions, complexity/change-cost hotspots, measured-trace findings, and gain/effort rankings in real units.
- **Testing:** source-linked tests, existing coverage reports, named rules and transitions, missing protection and model-derived test plans.
- **Dependencies:** declared/used libraries, replacement impact, and confirmed opportunities to reuse established libraries.
- **Behavior and acceptance:** guarded simulation, exhaustive model checks within bounds, counterexamples, scenarios, before/after evidence and failing acceptance gates.
- **Medallion pipeline:** seven streams share bronze → silver → gold, one graph and one evidence ladder.

Archify also has explainer pages, story/video exports and PR/MR walkthroughs that Atlas does not replicate. See the comparison rather than treating “enhanced” as a universal superset claim.

## Manual use from the source repository

The source checkout keeps runtime in `atlas-skill/`. These commands work without installing the skill:

```sh
node atlas-skill/scripts/atlas.cjs "/path/to/project" --out "/path/to/project/atlas-output"
node atlas-skill/scripts/query.cjs "/path/to/project/atlas-output/atlas.graph.json" --top --json
```

From an installed skill, replace `atlas-skill/scripts` with the absolute installed `atlas/scripts` path. Never resolve bundled scripts relative to the target project's working directory.

For a fictional demo:

```sh
node atlas-skill/scripts/build.cjs atlas-skill/examples/shopcore.graph.json -o atlas-demo.html
```

For change investigation:

```sh
node atlas-skill/scripts/query.cjs "/path/to/project/atlas-output/atlas.graph.json" "src/example.ts" impact --json
node atlas-skill/scripts/query.cjs "/path/to/project/atlas-output/atlas.graph.json" "src/example.ts" tests --json
node atlas-skill/scripts/atlas.cjs "/path/to/project" --out "/path/to/project/atlas-output" --check
```

Use actual collected ids or file paths. Queries support `about`, `impact`, `rules`, `model`, `accept`, `tests`, `deps`, and `--top`. Establish a normal baseline **before** editing and checking. First checks without a baseline fail. Unmet/undecidable goals, new violations, weakened guarantees and downgraded evidence also fail. Without declared goals, a passing check means the three gates passed—not that every historical issue is fixed.

## Boundaries

Static import analysis focuses on JS/TS/Python; other supported source languages have limited collection. No existing report, trace or model means an empty stream, not success. Static N+1, O(n²), dead-code and wheel hits need confirmation. No invented ROI or timing.

Scripts do not run the analyzed project's tests, builds, installs or code, and do not fetch remote data. Test plans are framework-neutral steps, not executable tests. Simulation and invariant checks concern a graph model, not proof of real code. CLI and offline-page labels currently remain Chinese; the skill's first-run instructions are English. Graphs can disclose private paths or architecture; review before sharing.

## Development and releases

```sh
node --test atlas-skill/test/cli-e2e.test.cjs
node --test atlas-skill/test/install.test.cjs
python3 atlas-skill/scripts/pack.py --format skill --out /tmp/atlas-agent-skill.zip
python3 atlas-skill/scripts/pack.py --format source --out /tmp/atlas-source.zip
```

Packaging uses Python 3 only for release development; installing and running the skill use Node only. Developer core tests use `bun install` then `bunx vitest run --maxWorkers=2`. Offline browser tests use Python Playwright; see [contribution instructions](CONTRIBUTING.md).

[Skill entry](atlas-skill/SKILL.md) · [Installation](atlas-skill/README.md) · [Graph reference](atlas-skill/reference/graph.md) · [Acceptance](atlas-skill/ACCEPTANCE.md) · [Third-party notices](atlas-skill/THIRD_PARTY.md) · [Security](SECURITY.md) · [MIT License](LICENSE)
