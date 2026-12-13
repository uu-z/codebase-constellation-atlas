#!/usr/bin/env node
/*
 * Step 1, 2 and 7 of the collection: everything that can be counted instead of
 * judged. Emits files, modules, import dependencies, sizes, complexity, change
 * frequency and co-change pairs as a graph fragment.
 *
 *   node collect.cjs <repo> [-o atlas.collected.json] [--days 365]
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const repo = path.resolve(args.find((a, i) => !a.startsWith("-") && !["-o", "--days"].includes(args[i - 1])) || ".");
const out = flag("-o", "atlas.collected.json");
const days = Number(flag("--days", "365"));

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", "out", "coverage", "vendor", ".next", ".nuxt", ".cache", "target", "__pycache__", ".venv", "venv", ".turbo", ".output", "tmp"]);
const JS = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"]);
const CODE = new Set([...JS, ".py", ".go", ".rs", ".java", ".rb", ".php", ".cs", ".kt", ".swift", ".vue", ".svelte"]);
const rel = (p) => path.relative(repo, p).split(path.sep).join("/");

/* ---- 1. inventory ---- */
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".") { if (entry.isDirectory()) continue; }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) walk(full); continue; }
    const ext = path.extname(entry.name);
    if (!CODE.has(ext) || /\.min\.js$|\.d\.ts$/.test(entry.name)) continue;
    const stat = fs.statSync(full);
    if (stat.size > 1024 * 1024) continue;
    files.push({ path: rel(full), ext, text: fs.readFileSync(full, "utf8") });
  }
})(repo);
if (!files.length) { console.error(`在 ${repo} 下没有找到代码文件`); process.exit(1); }

const isTest = (p) => /(^|\/)(tests?|__tests__|spec|e2e)\//.test(p) || /\.(test|spec)\.[a-z]+$/.test(p);
const complexity = (f) => {
  const pattern = f.ext === ".py" ? /\b(if|elif|for|while|except|and|or)\b/g : /\b(if|for|while|case|catch)\b|&&|\|\||\?\?|\?(?=[^.?:])/g;
  return 1 + (f.text.match(pattern) || []).length;
};

// A module is a directory. Pick the depth that gives a readable number of modules.
const dirAt = (p, depth) => { const parts = p.split("/").slice(0, -1); return parts.slice(0, depth).join("/") || "(root)"; };
let depth = 1;
for (let d = 1; d <= 4; d++) {
  depth = d;
  const n = new Set(files.map((f) => dirAt(f.path, d))).size;
  if (n >= 5) break;
}
const moduleOf = (p) => dirAt(p, depth);

const entities = [];
const relations = [];
const modules = new Map();
for (const f of files) {
  const m = moduleOf(f.path);
  if (!modules.has(m)) modules.set(m, { loc: 0, files: 0, first: f.path, aux: true });
  // Tests, examples, docs and tooling use the code but are not part of it.
  if (!isTest(f.path) && !/^(examples?|docs?|scripts?|tools?|benchmarks?)(\/|$)/.test(m) && m !== "(root)") modules.get(m).aux = false;
  const loc = f.text.split("\n").filter((l) => l.trim()).length;
  modules.get(m).loc += loc;
  modules.get(m).files += 1;
  f.loc = loc;
  f.complexity = complexity(f);
}
for (const [dir, m] of modules) entities.push({ id: `mod:${dir}`, kind: "module", name: dir, metrics: { loc: m.loc, files: m.files }, ...(m.aux ? { attrs: { auxiliary: true } } : {}), source: { file: dir === "(root)" ? m.first : dir }, origin: "observed" });
const shortName = (p) => p.split("/").slice(-2).join("/");
for (const f of files) {
  entities.push({ id: `file:${f.path}`, kind: "file", name: shortName(f.path), parent: `mod:${moduleOf(f.path)}`, metrics: { loc: f.loc, complexity: f.complexity }, attrs: { lang: f.ext.slice(1), ...(isTest(f.path) ? { test: true } : {}) }, source: { file: f.path }, origin: "observed" });
}

/* ---- 2. structure: imports ---- */
const known = new Set(files.map((f) => f.path));
// tsconfig allows comments and trailing commas; remove them without touching strings such as "src/**/*".
function stripJsonComments(text) {
  let out = "", i = 0, inString = false;
  while (i < text.length) {
    const ch = text[i], next = text[i + 1];
    if (inString) { out += ch; if (ch === "\\") { out += next; i++; } else if (ch === '"') inString = false; i++; }
    else if (ch === '"') { inString = true; out += ch; i++; }
    else if (ch === "/" && next === "/") { while (i < text.length && text[i] !== "\n") i++; }
    else if (ch === "/" && next === "*") { i = text.indexOf("*/", i + 2); i = i < 0 ? text.length : i + 2; }
    else { out += ch; i++; }
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}
let aliases = [];
for (const name of ["tsconfig.json", "jsconfig.json"]) {
  try {
    const raw = stripJsonComments(fs.readFileSync(path.join(repo, name), "utf8"));
    const co = JSON.parse(raw).compilerOptions || {};
    const base = co.baseUrl || ".";
    aliases = Object.entries(co.paths || {}).map(([k, v]) => {
      const [head, tail] = k.split("*");
      return { head, tail, wild: k.includes("*"), target: path.posix.join(base, String(v[0])) };
    });
    break;
  } catch (_) { /* no usable config */ }
}
function resolveJs(from, spec) {
  let target = null;
  if (spec.startsWith(".")) target = path.posix.join(path.posix.dirname(from), spec);
  else {
    const a = aliases.find((x) => (x.wild ? spec.startsWith(x.head) && spec.endsWith(x.tail) && spec.length >= x.head.length + x.tail.length : spec === x.head));
    if (a) target = path.posix.normalize(a.wild ? a.target.replace("*", spec.slice(a.head.length, spec.length - a.tail.length)) : a.target);
  }
  if (target === null) return null;
  const bare = target.replace(/\.(js|jsx|mjs|cjs)$/, "");
  for (const base of [target, bare]) {
    if (known.has(base)) return base;
    for (const ext of JS) if (known.has(base + ext)) return base + ext;
    for (const ext of JS) if (known.has(`${base}/index${ext}`)) return `${base}/index${ext}`;
  }
  return null;
}
function resolvePy(from, spec) {
  const dots = /^\.+/.exec(spec);
  let base;
  if (dots) { const up = from.split("/").slice(0, -dots[0].length); base = [...up, ...spec.slice(dots[0].length).split(".").filter(Boolean)].join("/"); }
  else base = spec.split(".").join("/");
  for (const root of dots ? [""] : ["", "src/"]) {
    if (known.has(`${root}${base}.py`)) return `${root}${base}.py`;
    if (known.has(`${root}${base}/__init__.py`)) return `${root}${base}/__init__.py`;
  }
  return null;
}
const fileDeps = new Map();
const addDep = (from, to, line, typeOnly) => {
  if (!to || to === from) return;
  const key = `${from}>${to}`;
  const cur = fileDeps.get(key);
  if (!cur) fileDeps.set(key, { from, to, line, typeOnly });
  else if (!typeOnly) cur.typeOnly = false;
};
const lineAt = (text, index) => text.slice(0, index).split("\n").length;
for (const f of files) {
  if (JS.has(f.ext)) {
    const patterns = [/(?:^|[\s;])(import|export)\s+(type\s+)?[^'"`;]*?from\s*['"]([^'"]+)['"]/g, /(?:^|[\s;])(import)\s*()['"]([^'"]+)['"]/g, /\b(require|import)\s*\(\s*()['"]([^'"]+)['"]\s*\)/g];
    for (const re of patterns) for (const m of f.text.matchAll(re)) addDep(f.path, resolveJs(f.path, m[3]), lineAt(f.text, m.index + m[0].indexOf(m[3])), !!m[2]);
  } else if (f.ext === ".py") {
    for (const m of f.text.matchAll(/^[ \t]*(?:from\s+([.\w]+)\s+import|import\s+([\w.]+))/gm)) addDep(f.path, resolvePy(f.path, m[1] || m[2]), lineAt(f.text, m.index), false);
  }
}
const modDeps = new Map();
for (const d of fileDeps.values()) {
  relations.push({ id: `imp:${d.from}>${d.to}`, kind: "depends", from: `file:${d.from}`, to: `file:${d.to}`, ...(d.typeOnly ? { attrs: { typeOnly: true } } : {}), source: { file: d.from, line: d.line }, origin: "observed" });
  const a = moduleOf(d.from), b = moduleOf(d.to);
  if (a === b) continue;
  const key = `${a}>${b}`;
  const cur = modDeps.get(key);
  if (!cur) modDeps.set(key, { a, b, count: 1, file: d.from, line: d.line, typeOnly: d.typeOnly });
  else { cur.count += 1; if (!d.typeOnly) cur.typeOnly = false; }
}
for (const d of modDeps.values()) relations.push({ id: `dep:${d.a}>${d.b}`, kind: "depends", from: `mod:${d.a}`, to: `mod:${d.b}`, attrs: { count: d.count, ...(d.typeOnly ? { typeOnly: true } : {}) }, source: { file: d.file, line: d.line }, origin: "observed" });

/* ---- 7. evolution: git history ---- */
// `collector` marks this fragment as script-measured: merging keeps these values when a later fragment disagrees.
const meta = { collector: "collect.cjs", historyDays: days };
let history = "未读取到提交历史";
try {
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  meta.commit = git("rev-parse", "HEAD").trim();
  // Line numbers come from the working tree, so say when it differs from that commit.
  if (git("status", "--porcelain", "--", ".").trim()) meta.dirty = true;
  const log = git("log", `--since=${days}.days`, "--no-merges", "--relative", "--name-only", "--pretty=format:\x01%an");
  const commits = log.split("\x01").filter(Boolean).map((chunk) => { const [author, ...names] = chunk.split("\n"); return { author, files: names.filter((n) => known.has(n)) }; });
  const churn = new Map(), authors = new Map(), pairs = new Map();
  for (const c of commits) {
    for (const f of c.files) { churn.set(f, (churn.get(f) || 0) + 1); if (!authors.has(f)) authors.set(f, new Set()); authors.get(f).add(c.author); }
    if (c.files.length < 2 || c.files.length > 25) continue;
    const sorted = [...c.files].sort();
    for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) { const k = `${sorted[i]}\x00${sorted[j]}`; pairs.set(k, (pairs.get(k) || 0) + 1); }
  }
  for (const e of entities) {
    if (e.kind !== "file") continue;
    const p = e.id.slice(5);
    if (churn.has(p)) { e.metrics.churn = churn.get(p); e.metrics.authors = authors.get(p).size; }
  }
  const strong = [...pairs].map(([k, n]) => { const [a, b] = k.split("\x00"); return { a, b, n, ratio: n / Math.min(churn.get(a), churn.get(b)) }; })
    .filter((p) => p.n >= 3 && p.ratio >= 0.5 && !(isTest(p.a) || isTest(p.b))).sort((x, y) => y.n - x.n).slice(0, 60);
  for (const p of strong) relations.push({ id: `co:${p.a}~${p.b}`, kind: "cochange", from: `file:${p.a}`, to: `file:${p.b}`, label: `${p.n} 次`, attrs: { count: p.n, imports: fileDeps.has(`${p.a}>${p.b}`) || fileDeps.has(`${p.b}>${p.a}`) }, source: { file: p.a }, origin: "observed" });
  history = `近 ${days} 天 ${commits.length} 次提交，${churn.size} 个文件有改动，${strong.length} 对文件经常一起修改`;
} catch (e) {
  history = `未读取到提交历史（${String(e.message).split("\n")[0]}）`;
}

fs.writeFileSync(out, JSON.stringify({ meta, entities, relations }, null, 1));
console.log(`已写入 ${out}`);
console.log(`  文件 ${files.length} 个，模块 ${modules.size} 个（按目录第 ${depth} 级划分）`);
console.log(`  文件间引用 ${fileDeps.size} 条，模块间依赖 ${modDeps.size} 条`);
console.log(`  ${history}`);
