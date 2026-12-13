const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const Atlas = require('../atlas/lib/core.cjs');
const root = path.resolve(__dirname, '..', 'atlas');
const run = (name, args, cwd = os.tmpdir()) => spawnSync(process.execPath, [path.join(root, 'scripts', name + '.cjs'), ...args], { cwd, encoding: 'utf8', timeout: 60000 });
const okay = (r) => { assert.equal(r.status, 0, r.stderr || r.stdout); return r.stdout; };
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-e2e-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const repo = path.join(base, '中文 project'); fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'a.js'), "import { b } from './b.js'; export function a() { return b(); }");
  fs.writeFileSync(path.join(repo, 'src', 'b.js'), 'export function b() { return 1; }');
  fs.writeFileSync(path.join(repo, 'package.json'), '{"name":"fixture","type":"module"}');
  return { base, repo, out: path.join(base, 'output 中文') };
}
test('zero-install pipeline, external output, agent in repository, repeated runs and queries', (t) => {
  const { repo, out } = fixture(t);
  fs.writeFileSync(path.join(repo, 'atlas.agent.json'), JSON.stringify({ meta: { project: 'e2e-project' } }));
  okay(run('atlas', [repo, '--out', out]));
  const g = json(path.join(out, 'atlas.graph.json'));
  assert.equal(g.meta.project, 'e2e-project'); assert.equal(g.entities.filter(e => e.kind === 'file').length, 2);
  assert.ok(g.relations.some(r => r.kind === 'depends'));
  assert.ok(g.meta.inputs.some(i => i.by === 'collect.cjs'));
  okay(run('validate', [path.join(out, 'atlas.graph.json')]));
  for (const what of ['about', 'impact', 'rules', 'model', 'accept', 'tests', 'deps']) JSON.parse(okay(run('query', [path.join(out, 'atlas.graph.json'), 'file:src/a.js', what, '--json'])));
  JSON.parse(okay(run('query', [path.join(out, 'atlas.graph.json'), '--top', '--json'])));
  okay(run('atlas', [repo, '--out', out, '--check']));
  const second = json(path.join(out, 'atlas.graph.json'));
  assert.ok(second.meta.previous); assert.equal(second.entities.length, g.entities.length);
  const explicit = path.join(out, 'other.json'); fs.writeFileSync(explicit, '{"meta":{"project":"explicit"}}');
  okay(run('atlas', [repo, '--out', out, '--agent', explicit])); assert.equal(json(path.join(out, 'atlas.graph.json')).meta.project, 'explicit');
});
test('first check has no baseline and cannot pass', (t) => {
  const { repo, out } = fixture(t); assert.notEqual(run('atlas', [repo, '--out', out, '--check']).status, 0); assert.equal(fs.existsSync(out), false);
});
test('invalid fragment leaves all previous outputs intact', (t) => {
  const { repo, out } = fixture(t); okay(run('atlas', [repo, '--out', out]));
  const files = ['atlas.graph.json', 'atlas.html', 'atlas.collected.json']; const before = files.map(f => fs.readFileSync(path.join(out,f)));
  fs.writeFileSync(path.join(repo, 'atlas.agent.json'), '{"entities":[null]}');
  assert.notEqual(run('atlas', [repo, '--out', out]).status, 0);
  files.forEach((f,i) => assert.deepEqual(fs.readFileSync(path.join(out,f)), before[i]));
});
test('CLI errors are nonzero, help succeeds, malformed graph does not crash validation', (t) => {
  const { base, repo } = fixture(t);
  for (const name of ['atlas','collect','merge','build','validate','query','tests','simulate','export-tla']) {
    okay(run(name, ['--help'])); assert.notEqual(run(name, ['--unknown']).status, 0); assert.notEqual(run(name, []).status, 0);
  }
  for (const args of [[repo,'--days','0'],[repo,'--days','NaN'],[repo,'--out'],[path.join(base,'missing')]]) assert.notEqual(run('atlas', args).status, 0);
  const bad = path.join(base,'bad.json'); fs.writeFileSync(bad, '{');
  for (const name of ['merge','build','validate','query','tests','simulate','export-tla']) assert.notEqual(run(name,[bad]).status,0);
  assert.ok(Atlas.validate({meta:{schema:Atlas.SCHEMA,project:'bad'},entities:[null]}).errors.length);
});
test('output cannot overwrite input; exporters read only silver', (t) => {
  const { base } = fixture(t); const source = path.join(root,'examples','shopcore.graph.json'); const graph = path.join(base,'graph.json'); fs.copyFileSync(source,graph);
  const before = fs.readFileSync(graph);
  for (const name of ['build','merge','simulate','export-tla']) assert.notEqual(run(name,[graph,'-o',graph]).status,0);
  okay(run('build',[graph,'-o',path.join(base,'nested','atlas.html')]));
  okay(run('simulate',[graph,'sm:order','-o',path.join(base,'sim.html')]));
  okay(run('export-tla',[graph,'sm:order','-o',path.join(base,'Order.tla')]));
  const plans = JSON.parse(okay(run('tests',[graph,'sm:order','--json']))); assert.ok(plans[0].cases.length > 0);
  assert.match(fs.readFileSync(path.join(base,'Order.tla'),'utf8'), /MODULE/); assert.deepEqual(fs.readFileSync(graph),before);
});
test('collector skips symbolic links and explicit output directories', (t) => {
  const { base, repo } = fixture(t); const outside = path.join(base,'secret.js'); fs.writeFileSync(outside,'export const privateData = 1;');
  fs.symlinkSync(outside,path.join(repo,'linked.js'));
  const generated = path.join(repo,'results'); fs.mkdirSync(generated); fs.writeFileSync(path.join(generated,'generated.js'),'export const x = 1;');
  const file = path.join(base,'collected.json'); okay(run('collect',[repo,'-o',file,'--exclude',generated]));
  assert.equal(json(file).entities.filter(e => e.kind === 'file').length,2);
});
test('declared goals and actual check exit codes', (t) => {
  const { repo, out } = fixture(t); const agent = path.join(repo,'atlas.agent.json');
  fs.writeFileSync(agent, '{"meta":{"project":"goals"}}'); okay(run('atlas',[repo,'--out',out]));
  fs.writeFileSync(agent, '{"meta":{"project":"goals"},"goals":[{"id":"goal:1","claim":"missing"}]}');
  assert.notEqual(run('atlas',[repo,'--out',out,'--check']).status,0);
});
test('a repaired refuted rule needs a named regression even when no tests were collected', () => {
  const g = json(path.join(root,'examples','shopcore.graph.json')); const before = Atlas.snapshot(g);
  const rule = Atlas.claims(g).find(c => c.rule && c.status === 'refuted'); assert.ok(rule);
  const after = structuredClone(g); after.relations = after.relations.filter(r => r.kind !== 'verifies');
  const all = Atlas.claims(after).map(c => c.id === rule.id ? {...c,status:'proved',proof:{level:2}} : c);
  assert.equal(Atlas.acceptance(before,after,all).items.find(i => i.id === rule.id).verdict,'unmet');
});
test('three acceptance gates and missing measured traces are not a repair', () => {
  const g = json(path.join(root,'examples','shopcore.graph.json')); const before = Atlas.snapshot(g);
  const all = Atlas.claims(g); const measured = all.find(c => c.gain && c.gain.trace && c.gain.basis === 'measured'); assert.ok(measured);
  const after = structuredClone(g); after.traces = after.traces.filter(t => t.id !== measured.gain.trace);
  const acc = Atlas.acceptance(before,after,all.filter(c => c.id !== measured.id)); assert.equal(acc.items.find(i => i.id === measured.id).verdict,'undecided');
  const weakened = all.map(c => c.rule && c.status === 'proved' ? {...c,status:'unchecked',proof:{level:0}} : c);
  assert.ok(Atlas.acceptance(before,g,weakened).gates.weakened.length > 0);
  const downgraded = all.map(c => c.proof.level >= 3 ? {...c,proof:{level:1}} : c);
  assert.ok(Atlas.acceptance(before,g,downgraded).gates.downgraded.length > 0);
  const added = [...all,{id:'new:violation',title:'new',status:'refuted',severity:'warn',proof:{level:2},targets:[]}];
  assert.ok(Atlas.acceptance(before,g,added).gates.added.some(c => c.id === 'new:violation'));
});

function modeled(t) {
  const f = fixture(t);
  const agent = path.join(f.repo,'atlas.agent.json');
  const g = json(path.join(root,'examples','shopcore.graph.json'));
  delete g.meta.previous; delete g.meta.inputs;
  fs.writeFileSync(agent, JSON.stringify(g)); okay(run('atlas',[f.repo,'--out',f.out]));
  return {...f,agent,g};
}
test('real --check succeeds only after rule repair plus named regression', (t) => {
  const {repo,out,agent,g} = modeled(t);
  g.relations.find(r => r.id === 'tr:created>cancelled:pay-timeout').attrs.effect = {stock_held:false};
  g.relations.find(r => r.id === 'ver:order.test:user-cancel').attrs.rules = ['inv:order:cancel-frees-stock'];
  g.goals = [{id:'goal:repair',claim:'inv:order:cancel-frees-stock'}];
  fs.writeFileSync(agent,JSON.stringify(g)); okay(run('atlas',[repo,'--out',out,'--check']));
});
test('real --check fails on a new violation', (t) => {
  const {repo,out,agent,g} = modeled(t);
  g.invariants.find(i => i.id === 'inv:order:pay-before-ship').expr = 'false';
  fs.writeFileSync(agent,JSON.stringify(g)); assert.equal(run('atlas',[repo,'--out',out,'--check']).status,1);
});
test('real --check fails on a weakened guarantee', (t) => {
  const {repo,out,agent,g} = modeled(t);
  g.invariants.find(i => i.id === 'inv:order:pay-before-ship').expr = 'unknown_var == 1';
  fs.writeFileSync(agent,JSON.stringify(g)); assert.equal(run('atlas',[repo,'--out',out,'--check']).status,1);
});
test('real --check fails after a pinning test is removed', (t) => {
  const {repo,out,agent,g} = modeled(t);
  g.relations = g.relations.filter(r => r.id !== 'ver:order.test:pay-before-ship');
  fs.writeFileSync(agent,JSON.stringify(g)); assert.equal(run('atlas',[repo,'--out',out,'--check']).status,1);
});
test('deleting the original rule is undecided, not repaired', () => {
  const g = json(path.join(root,'examples','shopcore.graph.json')); const before = Atlas.snapshot(g);
  const rule = Atlas.claims(g).find(c => c.rule && c.status === 'refuted'); assert.ok(rule);
  const all = Atlas.claims(g).filter(c => c.id !== rule.id);
  const acc = Atlas.acceptance(before,g,all);
  assert.equal(acc.items.find(i => i.id === rule.id).verdict,'undecided');
  assert.ok(acc.gates.downgraded.some(c => c.id === rule.id));
  assert.equal(acc.ok,false);
});
