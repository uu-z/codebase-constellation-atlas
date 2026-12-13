# atlas-skill rules

The project-wide rules are in the root `AGENTS.md`; these are the ones that only concern this folder.

- An object page is `dossier()`: facts, one diagram across every relation kind, what passes through it, what a change reaches. Add a fact or a block there rather than a new per-object diagram, because single-relation diagrams were rejected as too thin; a block without data is omitted, never filled in.
- Leaf kinds (`LEAF_KINDS`) have no page: `pageOf()` sends them to their holder with a focus, so the route, tree and search all go through it.
- `bridge()` places objects by source file path only and is derived on every read, never written into a graph, because name matching would invent structure and stored links would go stale.
- A finding may carry `gain` (value, unit, basis) and `effort`; `ledger()` ranks open findings per unit and never fuses units into one score, because the user wants high-ROI work in numbers and rejected scores that cannot be acted on. A new detector should set a gain whenever the graph holds a number for it.
- A `gain.basis` of `measured` must point at a measured trace (the validator enforces it); text-rule hits from `collect.cjs` (`attrs.suspects`, `unreferenced`) are suspicions with status `inferred` and no gain until a trace or the agent (`confirmed`) backs them.
- Detector thresholds live in `THRESHOLDS` and are overridable per graph in `meta.thresholds`; do not hard-code a threshold in a detector.
