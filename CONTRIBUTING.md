# Contributing to Atlas

`atlas/` is the skill exactly as a host installs it: runtime scripts, `SKILL.md`, references and bundled examples only. Tests live in `tests/`, release tooling in `tools/`. The runtime needs Node.js 22 or newer and must stay free of third-party dependencies. Never hand-edit generated HTML or graphs; change the collector, the kernel or the template.

## Verify

```bash
node --test tests/cli-e2e.test.cjs tests/skill.test.cjs
bun install && bunx vitest run --maxWorkers=2
```

Offline browser regression is a development tool: `python3 -m pip install playwright`, `python3 -m playwright install chromium`, then `python3 tests/offline-e2e.py`. It opens the generated page from `file://`, blocks all network requests and needs no server.

A new detector needs a concrete input and a failing assertion. Scripts never run the analysed project's tests. In a pull request, state the environment, the steps, the result and what was not verified; never present a static inference as a measurement.

## Release

The skills installer takes `atlas/` straight from the repository. For hosts without it, `python3 tools/pack.py --out /tmp/atlas-agent-skill.zip` zips the same folder reproducibly. After any change to `README.md`, run every command it prints once, exactly as written, and keep `README_ZH.md` in step.
