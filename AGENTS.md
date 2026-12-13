<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- The product is the skill in `atlas-skill/`: an agent collects a repository into one graph file with a fixed structure, and the offline `atlas.html` is only a projection of that graph. Never hand-author a diagram; add data to a graph or a recipe to the core.
- `public/atlas.html` is generated, because the user asked for a pure HTML prototype that opens offline. Do not edit it: change `atlas-skill/template/atlas.html` (page, inline CSS and renderers) or `atlas-skill/lib/core.cjs`, then rebuild with `node atlas-skill/scripts/build.cjs atlas-skill/examples/shopcore.graph.json atlas-skill/examples/zustand.graph.json atlas-skill/examples/atlas.graph.json -o public/atlas.html`.
- `atlas-skill/lib/core.cjs` holds the graph validator, detectors, recipes and layout, and is shared by the page (inlined) and the Node scripts (required), so it stays one dependency-free plain script with no browser or Node APIs.
- Skill scripts are zero-dependency `.cjs` files, so they run in any repository whatever its package type.
- A new diagram is a recipe in `RECIPES` plus, only for a new visual form, a renderer in the template; add one only when a rule's counterexample or a finding cannot be read on an existing diagram, since diagram count is not a goal. A new problem type is a detector in `runDetectors` with a test in `src/test/atlas-core.test.ts`.
- Every entity, relation, trace, table and finding carries a source file and an `origin`; traces state `measured`. The validator rejects graphs that break this, since it is what keeps collected data honest.
- `src/routes/index.tsx` only frames `/atlas.html` in an iframe so the preview shows it; keep app logic out of the React side.
- Object directory indexing, recursive scopes and automatic view selection live in the shared core; the template only presents them, so offline and Node consumers use the same graph-derived decisions.
- Rules (`invariants`) are checked by the exhaustive checker in the core; a rule is reported as passing only when every reachable case was explored, and anything else (undeclared variables, hitting the limit) is `unchecked`, so the page never claims more than was verified.
- Detector findings, agent findings and rule results reach the page as one list from `claims()` with a `status`; present them through that one shape rather than adding a second kind of card.
- The page has no chart-type matrix and no custom projection controls: the user rejected browsing by diagram type, so entry stays the object directory.
- The pipeline is a medallion: fragments (bronze) are merged by `mergeParts` in the core into one validated graph (silver), and pages, prototypes and TLA+ (gold) only read that graph. Gold scripts never write a graph and `merge.cjs` writes nothing that fails validation, because Atlas is checked against this paradigm in its own example.
- `examples/zustand.graph.json` and `examples/atlas.graph.json` are merge output; change the `*.agent.json` fragment or the scripts and re-run `collect.cjs` then `merge.cjs`, since hand edits lose the recorded inputs.
- A paradigm is an entry in `PARADIGMS`: roles plus rule functions that return hits, an unchecked reason, or neither. Results reach the page through `claims()` rule by rule; there is no alignment score, because a percentage cannot be acted on.
- Atlas is positioned as the project's panoramic projection OS, in four layers: drivers (collection), kernel (`core.cjs`, merge, validate), applications (page, prototypes, query, TLA+) and desktop (`template/atlas.html`). A new capability must belong to one of them.
- The desktop is a panorama home, an object tree, one dossier page per object (plus a behaviour lens when it can run) and conclusions in three sections; `tree`, `lenses`, `home`, `lineage`, `dossier`, `describe`, `impact` and `diff` are computed in the core so the page, `query.cjs` and `atlas.cjs` agree.
- An object page is `dossier()`: facts, one diagram across every relation kind, what passes through it, what a change reaches. Add a fact or a block there rather than a new per-object diagram, because single-relation diagrams were rejected as too thin; a block without data is omitted, never filled in.
- Leaf kinds (`LEAF_KINDS`) have no page: `pageOf()` sends them to their holder with a focus, so the route, tree and search all go through it.
- `bridge()` places objects by source file path only and is derived on every read, never written into a graph, because name matching would invent structure and stored links would go stale.
- A finding may carry `gain` (value, unit, basis) and `effort`; `ledger()` ranks open findings per unit and never fuses units into one score, because the user wants high-ROI work in numbers and rejected scores that cannot be acted on. A new detector should set a gain whenever the graph holds a number for it.
- A `gain.basis` of `measured` must point at a measured trace (the validator enforces it); text-rule hits from `collect.cjs` (`attrs.suspects`, `unreferenced`) are suspicions with status `inferred` and no gain until a trace or the agent (`confirmed`) backs them.
- Detector thresholds live in `THRESHOLDS` and are overridable per graph in `meta.thresholds`; do not hard-code a threshold in a detector.
- Simulation runs on `simulator()`, which shares `machineModel` and the expression evaluator with the checker, so what a person can step through is exactly what was verified; the page only presents it.
