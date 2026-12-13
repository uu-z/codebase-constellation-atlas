const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname,'..');
const run = (script,args,cwd=os.tmpdir()) => spawnSync(process.execPath,[script,...args],{cwd,encoding:'utf8',timeout:60000});
const okay = r => assert.equal(r.status,0,r.stderr || r.stdout);
function temp(t){const p=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-install-test-'));t.after(()=>fs.rmSync(p,{recursive:true,force:true}));return p;}
test('install a discovered skill and run it from another project working directory without dependencies',t=>{
  const p=temp(t), parent=path.join(p,'agent skills 中文');
  okay(run(path.join(root,'scripts/install.cjs'),['--target',parent]));
  const installed=path.join(parent,'atlas');
  const manifest=fs.readFileSync(path.join(installed,'SKILL.md'),'utf8');
  assert.ok(manifest.startsWith('---\nname: atlas\n'));
  for(const file of ['scripts/atlas.cjs','scripts/cli.cjs','lib/core.cjs','template/atlas.html','reference/graph.md','reference/workflow.md','reference/archify.md','LICENSE'])assert.ok(fs.existsSync(path.join(installed,file)),file);
  assert.equal(fs.existsSync(path.join(installed,'node_modules')),false);
  const project=path.join(p,'target repo');fs.mkdirSync(project);fs.writeFileSync(path.join(project,'main.js'),'export const answer=42;');
  fs.writeFileSync(path.join(project,'atlas.agent.json'),'{"meta":{"project":"installed-skill-e2e"}}');
  const out=path.join(project,'atlas-output');
  okay(run(path.join(installed,'scripts/atlas.cjs'),[project,'--out',out],project));
  const graph=JSON.parse(fs.readFileSync(path.join(out,'atlas.graph.json'),'utf8'));
  assert.equal(graph.meta.project,'installed-skill-e2e');assert.ok(graph.entities.some(e=>e.id==='file:main.js'));
  assert.ok(fs.readFileSync(path.join(out,'atlas.html'),'utf8').includes('installed-skill-e2e'));
  const query=run(path.join(installed,'scripts/query.cjs'),[path.join(out,'atlas.graph.json'),'file:main.js','about','--json'],project);okay(query);assert.ok(JSON.parse(query.stdout));
  okay(run(path.join(installed,'scripts/atlas.cjs'),[project,'--out',out,'--check'],project));
});
test('existing installation is refused without changing user files',t=>{
  const p=temp(t),dir=path.join(p,'atlas');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'SKILL.md'),'keep my skill');
  assert.notEqual(run(path.join(root,'scripts/install.cjs'),['--target',p]).status,0);
  assert.equal(fs.readFileSync(path.join(dir,'SKILL.md'),'utf8'),'keep my skill');assert.deepEqual(fs.readdirSync(dir),['SKILL.md']);
});
test('missing target, unknown arguments, overlap and broken destination links are refused',t=>{
  const script=path.join(root,'scripts/install.cjs');const p=temp(t);
  for(const args of [[],['--unknown'],['--target'],['--target',root],['--target',path.join(root,'inside')]])assert.notEqual(run(script,args).status,0);
  fs.symlinkSync(path.join(p,'missing'),path.join(p,'atlas'),'junction');
  assert.notEqual(run(script,['--target',p]).status,0);assert.ok(fs.lstatSync(path.join(p,'atlas')).isSymbolicLink());
});
test('install a skill-only release whose source folder matches the manifest name',t=>{
  const p=temp(t), release=path.join(p,'release','atlas');fs.mkdirSync(path.dirname(release),{recursive:true});
  fs.cpSync(root,release,{recursive:true});fs.copyFileSync(path.join(root,'..','LICENSE'),path.join(release,'LICENSE'));
  const parent=path.join(p,'host');okay(run(path.join(release,'scripts/install.cjs'),['--target',parent]));
  assert.ok(fs.existsSync(path.join(parent,'atlas','SKILL.md')));
  const demo=path.join(p,'demo.html');okay(run(path.join(parent,'atlas','scripts/build.cjs'),[path.join(parent,'atlas','examples/shopcore.graph.json'),'-o',demo]));
  assert.ok(fs.statSync(demo).size>10000);
});
