#!/usr/bin/env node
/* Install one portable skill without executing project code or fetching dependencies. */
const fs = require('fs');
const path = require('path');
const cli = require('./cli.cjs');
const { options } = cli.parse('Usage: node install.cjs --target <agent-skills-directory>', ['--target'], [], 0, 0);
if (!options['--target']) { console.error('--target is required: pass the parent skills directory.'); process.exit(2); }
const source = path.resolve(__dirname, '..');
const parent = path.resolve(options['--target']);
const destination = path.join(parent, 'atlas');
if (destination === source || source.startsWith(destination + path.sep) || destination.startsWith(source + path.sep)) throw new Error('Installation cannot overlap the source skill.');
if (fs.existsSync(destination) || (() => { try { fs.lstatSync(destination); return true; } catch { return false; } })()) throw new Error('Atlas already exists at the destination; no files were changed.');
// Validate the complete payload before creating the target.
const files = [];
function gather(dir, relative = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = path.join(relative, entry.name), full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Skill payload must not contain symbolic links.');
    if (entry.isDirectory()) gather(full, rel);
    else if (entry.isFile()) files.push({rel, full});
  }
}
for (const folder of ['scripts','lib','template','reference','schema','examples']) {
  const directory = path.join(source,folder);
  if (fs.lstatSync(directory).isSymbolicLink() || !fs.lstatSync(directory).isDirectory()) throw new Error(`Invalid skill directory: ${folder}`);
  gather(directory,folder);
}
for (const name of ['SKILL.md','README.md','THIRD_PARTY.md','ACCEPTANCE.md']) {
  const full = path.join(source,name);
  if (!fs.lstatSync(full).isFile() || fs.lstatSync(full).isSymbolicLink()) throw new Error(`Invalid skill file: ${name}`);
  files.push({rel:name,full});
}
const license = fs.existsSync(path.join(source,'LICENSE')) ? path.join(source,'LICENSE') : path.join(source,'..','LICENSE');
if (!fs.lstatSync(license).isFile() || fs.lstatSync(license).isSymbolicLink()) throw new Error('Invalid skill license.');
files.push({rel:'LICENSE',full:license});
if (!fs.readFileSync(path.join(source,'SKILL.md'),'utf8').startsWith('---\nname: atlas\n')) throw new Error('Invalid Atlas skill manifest.');
fs.mkdirSync(parent,{recursive:true});
const realParent = fs.realpathSync(parent);
if (realParent === source || realParent.startsWith(source + path.sep)) throw new Error('Resolved destination overlaps the source skill.');
const staging = fs.mkdtempSync(path.join(realParent,'.atlas-install-'));
try {
  for (const file of files) {
    const target = path.join(staging,file.rel); fs.mkdirSync(path.dirname(target),{recursive:true}); fs.copyFileSync(file.full,target);
  }
  // mkdir exclusively claims the destination; an existing directory is never replaced.
  fs.mkdirSync(destination);
  try { for (const entry of fs.readdirSync(staging)) fs.renameSync(path.join(staging,entry),path.join(destination,entry)); }
  catch (error) { fs.rmSync(destination,{recursive:true,force:true}); throw error; }
} finally { fs.rmSync(staging,{recursive:true,force:true}); }
console.log(`Atlas skill installed: ${path.join(destination,'SKILL.md')}`);
console.log('Reload your agent skills, then ask: Use Atlas to analyze this repository.');
