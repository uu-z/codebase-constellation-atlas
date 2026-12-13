# atlas-skill rules

The project-wide rules are in the root `AGENTS.md`; these are the ones that only concern this folder.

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

- Release packaging uses `scripts/pack.py`: source mode keeps repository paths; skill mode puts SKILL.md and runtime directly under atlas/ for discovery without website dependencies.
- Resolve runtime scripts from the installed SKILL.md directory, never the analyzed project; installation copies a fixed payload and refuses existing targets to protect user data.
