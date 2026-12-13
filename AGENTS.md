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

- The product is the skill in `atlas/`: an agent collects a repository into one graph file with a fixed structure, and the offline `atlas.html` is only a projection of that graph. Never hand-author a diagram; add data to a graph or a recipe to the core.
- `public/atlas.html` is generated, because the user asked for a pure HTML prototype that opens offline. Do not edit it: change `atlas/template/atlas.html` (page, inline CSS and renderers) or `atlas/lib/core.cjs`, then rebuild with `node atlas/scripts/build.cjs atlas/examples/shopcore.graph.json atlas/examples/zustand.graph.json atlas/examples/atlas.graph.json -o public/atlas.html`.
- `atlas/lib/core.cjs` holds the graph validator, detectors, recipes and layout, and is shared by the page (inlined) and the Node scripts (required), so it stays one dependency-free plain script with no browser or Node APIs.
- Skill scripts are zero-dependency `.cjs` files, so they run in any repository whatever its package type.
- A new diagram is a recipe in `RECIPES` plus, only for a new visual form, a renderer in the template; add one only when a rule's counterexample or a finding cannot be read on an existing diagram, since diagram count is not a goal. A new problem type is a detector in `runDetectors` with a test in `tests/atlas-core.test.ts` (tests live in `tests/`, outside the skill, so an installed skill carries only what it runs).
- Every entity, relation, trace, table and finding carries a source file and an `origin`; traces state `measured`. The validator rejects graphs that break this, since it is what keeps collected data honest.
- `src/routes/index.tsx` only frames `/atlas.html` in an iframe so the preview shows it; keep app logic out of the React side.
- Object directory indexing, recursive scopes and automatic view selection live in the shared core; the template only presents them, so offline and Node consumers use the same graph-derived decisions.
- Detector findings, agent findings and rule results reach the page as one list from `claims()` with a `status`; present them through that one shape rather than adding a second kind of card.
- The page has no chart-type matrix and no custom projection controls: the user rejected browsing by diagram type, so entry stays the object directory.
- The pipeline is a medallion: fragments (bronze) are merged by `mergeParts` in the core into one validated graph (silver), and pages, prototypes and TLA+ (gold) only read that graph. Gold scripts never write a graph and `merge.cjs` writes nothing that fails validation, because Atlas is checked against this paradigm in its own example.
- `examples/zustand.graph.json` and `examples/atlas.graph.json` are merge output; change the `*.agent.json` fragment or the scripts and re-run `collect.cjs` then `merge.cjs`, since hand edits lose the recorded inputs.
- Atlas is positioned as the project's panoramic projection OS, in four layers: drivers (collection), kernel (`core.cjs`, merge, validate), applications (page, prototypes, query, TLA+) and desktop (`template/atlas.html`). A new capability must belong to one of them.
- The desktop is a panorama home, an object tree, one dossier page per object (plus a behaviour lens when it can run) and conclusions in three sections; `tree`, `lenses`, `home`, `lineage`, `dossier`, `describe`, `impact` and `diff` are computed in the core so the page, `query.cjs` and `atlas.cjs` agree.
- Every concern is a stream through the medallion (structure, behaviour, perf, complexity, tests, deps, accept), listed in `STREAMS`; a new concern is a new stream with its three cells in `streams()`, never a new board or entry point, because the user sees them all as flows on one pipeline.

- CLI scripts share `scripts/cli.cjs` for parsing, input validation and safe writes; the launcher stages every output before publishing so failed generation preserves the last valid snapshot.
- CLI E2E uses Node's built-in test runner and offline browser E2E uses development-only Python Playwright; user execution stays dependency-free.
- `atlas/` is the installable skill and holds only runtime files, `SKILL.md`, references and bundled examples; tests, packaging and contributor rules stay outside it, because hosts copy the folder as-is.
- Installation follows Archify's flow (one line to the agent, `llms.txt`, the standard skills installer, then `atlas.cjs doctor`); do not add an installer or flow of our own, since the user rejected inventing one.
- `README.md` is the only user document and leads with install, ask, refine; detail goes into collapsed sections or `atlas/references/`. Keep `README_ZH.md` in step with it.
- Kernel rules (object pages, bridges, findings, thresholds, the checker, paradigms, simulation) and release rules are in `tools/AGENTS.md`.
