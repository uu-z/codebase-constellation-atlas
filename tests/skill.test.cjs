/* The installed skill: what a host copies must run on its own, from any working directory. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const source = path.resolve(__dirname, '..', 'atlas');
const run = (script, args, cwd = os.tmpdir()) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 60000 });
const okay = (r) => { assert.equal(r.status, 0, r.stderr || r.stdout); return r; };
function install(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-skill-test-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const installed = path.join(base, 'agent skills 中文', 'atlas');
  fs.cpSync(source, installed, { recursive: true });
  return { base, installed };
}

test('the skill folder holds only what an installed skill runs', () => {
  const top = fs.readdirSync(source).sort();
  assert.deepEqual(top, ['LICENSE', 'SKILL.md', 'THIRD_PARTY.md', 'examples', 'lib', 'references', 'schema', 'scripts', 'template']);
  const manifest = fs.readFileSync(path.join(source, 'SKILL.md'), 'utf8');
  assert.match(manifest, /^---\nname: atlas\ndescription: ".{80,1024}"\n---\n/);
  for (const link of manifest.matchAll(/\]\(([^)#]+)\)/g)) assert.ok(fs.existsSync(path.join(source, link[1])), `SKILL.md links to a missing file: ${link[1]}`);
  for (const script of manifest.matchAll(/<SKILL>\/(scripts\/[\w-]+\.cjs)/g)) assert.ok(fs.existsSync(path.join(source, script[1])), `SKILL.md names a missing script: ${script[1]}`);
});

test('a copied skill passes doctor and analyses a project from another directory', (t) => {
  const { base, installed } = install(t);
  const doctor = okay(run(path.join(installed, 'scripts/atlas.cjs'), ['doctor']));
  assert.match(doctor.stdout, /Atlas is ready/); assert.doesNotMatch(doctor.stdout, /FAIL/);
  const project = path.join(base, 'target repo'); fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'main.js'), 'export const answer=42;');
  fs.writeFileSync(path.join(project, 'atlas.agent.json'), '{"meta":{"project":"installed-skill-e2e"}}');
  const out = path.join(project, 'atlas-output');
  okay(run(path.join(installed, 'scripts/atlas.cjs'), [project, '--out', out], project));
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'atlas.graph.json'), 'utf8')).meta.project, 'installed-skill-e2e');
  assert.ok(fs.readFileSync(path.join(out, 'atlas.html'), 'utf8').includes('installed-skill-e2e'));
  JSON.parse(okay(run(path.join(installed, 'scripts/query.cjs'), [path.join(out, 'atlas.graph.json'), '--top', '--json'], project)).stdout);
  JSON.parse(okay(run(path.join(installed, 'scripts/query.cjs'), [path.join(out, 'atlas.graph.json'), 'file:main.js', 'about', '--json'], project)).stdout);
  okay(run(path.join(installed, 'scripts/atlas.cjs'), [project, '--out', out, '--check'], project));
  assert.equal(fs.existsSync(path.join(installed, 'node_modules')), false);
});

test('doctor names what is broken and exits non-zero', (t) => {
  const { installed } = install(t);
  fs.rmSync(path.join(installed, 'template/atlas.html'));
  const broken = run(path.join(installed, 'scripts/atlas.cjs'), ['doctor']);
  assert.equal(broken.status, 1); assert.match(broken.stdout, /FAIL {2}skill files: missing template\/atlas\.html/); assert.match(broken.stdout, /not ready/);
  assert.equal(run(path.join(installed, 'scripts/atlas.cjs'), ['doctor', 'extra']).status, 2);
  assert.equal(run(path.join(installed, 'scripts/atlas.cjs'), ['doctor', '--help']).status, 0);
});
