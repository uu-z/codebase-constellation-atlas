/* Shared CLI boundary: no runtime dependencies, no shell execution. */
const fs = require('fs');
const path = require('path');
const os = require('os');

process.on('uncaughtException', (error) => {
  console.error(`Atlas：${error.message}`);
  process.exit(1);
});

function parse(usage, values = [], switches = [], min = 0, max = Infinity) {
  const args = process.argv.slice(2), positional = [], options = {};
  if (args.includes('--help') || args.includes('-h')) { console.log(usage); process.exit(0); }
  let literal = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--' && !literal) { literal = true; continue; }
    if (!literal && values.includes(a)) {
      const next = args[++i];
      if (!next || next.startsWith('-')) { console.error(`${a} 缺少参数值\n${usage}`); process.exit(2); }
      options[a] = next;
    } else if (!literal && switches.includes(a)) options[a] = true;
    else if (!literal && a.startsWith('-')) { console.error(`未知参数：${a}\n${usage}`); process.exit(2); }
    else positional.push(a);
  }
  if (positional.length < min || positional.length > max) { console.error(usage); process.exit(2); }
  if (options['--days'] && (!/^\d+$/.test(options['--days']) || Number(options['--days']) < 1 || Number(options['--days']) > 100000)) {
    console.error('--days 必须是 1 到 100000 的整数'); process.exit(2);
  }
  return { positional, options };
}
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`无法读取 JSON ${file}：${error.message}`); }
}
function graph(file, Atlas) {
  const g = readJson(file);
  const errors = Atlas.validate(g).errors;
  if (errors.length) throw new Error(`图谱不合格 ${file}：${errors.slice(0, 5).join('；')}`);
  return g;
}
function distinct(out, inputs) {
  const canonical = (p) => fs.existsSync(p) ? fs.realpathSync(p) : path.resolve(p);
  if (inputs.some((p) => canonical(p) === canonical(out))) throw new Error('输出不能覆盖输入文件');
  if (fs.existsSync(out) && fs.lstatSync(out).isSymbolicLink()) throw new Error('输出不能是符号链接');
}
function write(out, text, inputs = []) {
  distinct(out, inputs);
  const dir = path.dirname(path.resolve(out));
  fs.mkdirSync(dir, { recursive: true });
  const temp = fs.mkdtempSync(path.join(dir, '.atlas-write-'));
  try { const file = path.join(temp, 'data'); fs.writeFileSync(file, text); fs.renameSync(file, out); }
  finally { fs.rmSync(temp, { recursive: true, force: true }); }
}
function temporary() { return fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-')); }
module.exports = { parse, readJson, graph, distinct, write, temporary };