# Kernel and release rules

The project-wide rules are in the root `AGENTS.md`; these concern the kernel in `atlas/lib` and `atlas/scripts`, and releases.

- An object page is `dossier()`: facts, one diagram across every relation kind, what passes through it, what a change reaches. Add a fact or a block there rather than a new per-object diagram, because single-relation diagrams were rejected as too thin; a block without data is omitted, never filled in.
- Leaf kinds (`LEAF_KINDS`) have no page: `pageOf()` sends them to their holder with a focus, so the route, tree and search all go through it.
- `bridge()` places objects by source file path only and is derived on every read, never written into a graph, because name matching would invent structure and stored links would go stale.
- A finding may carry `gain` (value, unit, basis) and `effort`; `ledger()` ranks open findings per unit and never fuses units into one score, because the user wants high-ROI work in numbers and rejected scores that cannot be acted on. A new detector should set a gain whenever the graph holds a number for it.
- A `gain.basis` of `measured` must point at a measured trace (the validator enforces it); text-rule hits from `collect.cjs` (`attrs.suspects`, `unreferenced`) are suspicions with status `inferred` and no gain until a trace or the agent (`confirmed`) backs them.
- Detector thresholds live in `THRESHOLDS` and are overridable per graph in `meta.thresholds`; do not hard-code a threshold in a detector.
- A conclusion shows one badge, `proof` (unchecked, inferred, computed from the graph or model, pinned by a test, measured), set in `claims()`; do not add a second status or basis label, since the ladder replaced them. Only a `verifies` relation naming the rule or scenario raises it to "pinned": an import alone is a reference, not a test of it.
- Test and dependency detectors run only when the graph holds `verifies` / `package` data, so a graph collected without them is reported as an empty stream cell, not as a project with no tests.
- "Fixed" is decided by `acceptance()`, never by a claim disappearing: a refuted rule also needs a pinning test, and a finding measured on a trace that was not collected again is `undecided`. `--check` fails on new violations, weakened rules, downgraded proof or unmet goals.
- Entity ids must not contain line numbers, or shifting lines would read as one problem fixed and another added.
- Scripts never run the project's tests and never touch the network; coverage and audit data are read only from reports already in the repository.

- `tools/pack.py` zips `atlas/` unchanged as a fallback for hosts without the skills installer; it must not add or drop files, so the zip and a direct install are the same skill.
- Resolve runtime scripts from the installed SKILL.md directory, never the analyzed project.
- `atlas/examples/atlas.graph.json` is collected from `atlas/` alone, so its test stream is empty by design: the tests live in `tests/`, outside the installed skill.
- Rules (`invariants`) are checked by the exhaustive checker in the core; a rule is reported as passing only when every reachable case was explored, and anything else (undeclared variables, hitting the limit) is `unchecked`, so the page never claims more than was verified.
- A paradigm is an entry in `PARADIGMS`: roles plus rule functions that return hits, an unchecked reason, or neither. Results reach the page through `claims()` rule by rule; there is no alignment score, because a percentage cannot be acted on.
- Simulation runs on `simulator()`, which shares `machineModel` and the expression evaluator with the checker, so what a person can step through is exactly what was verified; the page only presents it.
