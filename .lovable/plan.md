# Atlas as a real agent skill: Archify's flow, rebuilt skill layer and README

## What is wrong today

- The README opens with positioning, caveats and a zip download, then makes the reader run an installer with a path they have to work out. Nothing in the first screen shows what you get.
- Installation is a flow we invented (download zip, extract, run `install.cjs --target`). Archify's users paste one line to their agent.
- The skill folder is `atlas-skill/` while the skill is called `atlas`, and it mixes what ships (scripts, template) with what does not (tests, packaging, contributor rules). The standard skills installer cannot take it as it is, which is why a packaging step exists at all.
- `SKILL.md` reads like a rulebook: one flat procedure plus a long list of prohibitions, no routing by what the user asked.
- Three documents repeat the same boundaries paragraph (root README, skill README, SKILL.md).

## The flow we copy from Archify, step for step

```text
1. Install      paste one line to your agent  ->  agent reads llms.txt, installs, runs a self-check
2. Ask          one sentence in your project  ->  agent returns one offline HTML file
3. Refine       keep talking                  ->  "why is checkout slow", "what breaks if I change X", "verify my fix"
```

No zip, no installer path, no configuration, no second document to read before the first result.

## README (rewritten from scratch, about one third of today's length above the fold)

1. Name, one line, one screenshot of the panorama, link to the live demo (the preview already serves it).
2. **Install** – the one-line agent prompt, then the non-interactive command for people who prefer it:
   `npx -y skills@latest add <repo> --skill atlas --agent <agent> --global --copy --yes`
3. **Ask** – one copy-paste prompt, and the single file it returns.
4. **Keep going** – five example follow-ups, one per thing Atlas is good at (slow paths and N+1, what a change reaches, missing tests, reinvented libraries, verifying a fix).
5. **What you get** – four screenshots with one caption each (panorama home, an object dossier, the gain ranking, a state machine being stepped through).
6. **Atlas and Archify** – a short table: same install-and-ask experience; what Atlas adds; what Archify has that Atlas does not.
7. Collapsed sections for everything else: manual commands, generated files, limits, development.

`README_ZH.md` mirrors it in Chinese, as Archify does. Screenshots are taken from the real offline page built from the bundled examples, not mocked.

## Skill layer (restructured to Archify's layout)

```text
atlas/                 <- the skill, installable as-is, nothing else inside
  SKILL.md
  scripts/  lib/  template/  schema/  examples/
  references/          graph.md, workflow.md, archify.md
  LICENSE  THIRD_PARTY.md
llms.txt               <- install instructions written for an agent
tests/                 kernel, CLI, install and offline browser tests
tools/pack.py          release zip, kept only as an offline fallback
README.md  README_ZH.md  CONTRIBUTING.md  SECURITY.md  AGENTS.md
```

- `atlas-skill/` becomes `atlas/`; tests, packaging and contributor rules move out so an installed skill carries only what it runs.
- `llms.txt`: confirm scope (global or this project, which agent), list, install, run the self-check, report, stop. Same shape as Archify's.
- New self-check: `node <installed>/scripts/atlas.cjs doctor` – verifies the Node version and that every bundled file is present, then builds the bundled demo into a temporary folder. Prints one line per check and exits non-zero on any failure.
- `install.cjs` and the "download a zip and run our installer" path are removed. Without `npx`, the fallback is copying the `atlas/` folder into the agent's skills directory – one sentence in the README.
- `SKILL.md` rewritten in Archify's shape, with the detail pushed into `references/`:
  1. What to produce – a small router from the user's request to the action (understand the repo / find what is worth fixing / what a change reaches / step through a feature / verify a fix).
  2. First run – one command, what success looks like.
  3. Enrich – read source, write the fragment, rebuild.
  4. Delivery – what to hand back and in what order.
  5. Honesty rules – one short list, stated once.
  6. Setup and fallback.
- The skill's own README is deleted; the root README is the only user document.

## What does not change

The kernel, detectors, the offline page, the graph format and every command's behaviour. This is a packaging, entry-point and documentation change. Interface labels in the offline page stay Chinese for now and the README says so in one line.

## Checks before it is called done

- Install from this repository with the standard skills installer into a clean directory, run `doctor`, then run the Ask prompt's command against a fresh sample project and open the result offline.
- All existing tests pass from their new location; CI paths updated.
- Every command and prompt printed in the README is executed once exactly as written.

## Open item

The one-line install needs the public GitHub address of this project (`owner/repo`). I will write it as `<owner>/atlas` and fill it in the moment you give me the address; until then the verified path is installing from a local checkout.

## Technical details

- Rename with `git mv`; update `AGENTS.md` (root rules and build command), `vitest.config.ts`, `tsconfig.json`, CI workflow, `pack.py` allowlists, `examples/atlas.agent.json` and re-collect Atlas's own example so its test stream still resolves from `tests/`.
- `atlas-skill/AGENTS.md` rules merge into the root file's linked `tests/`-neutral location (`atlas/` must not contain agent-rule files that a host could load); keep within the size budget by condensing my own rules.
- `doctor` is a subcommand of the launcher using `cli.cjs`; exit codes follow the existing convention (2 usage, 1 failure). Covered by a new CLI test; `install.test.cjs` is replaced by a test that copies `atlas/` to a path with spaces and non-ASCII characters and runs `doctor` plus a first run from another working directory.
- `public/atlas.html` is rebuilt from the new path; `src/routes/index.tsx` is untouched.
