#!/usr/bin/env node
/*
 * Step 1, 2 and 7 of the collection: everything that can be counted instead of
 * judged. Emits files, modules, import dependencies, sizes, complexity, change
 * frequency and co-change pairs as a graph fragment; and per function its size,
 * complexity and nesting, the loops that may hide repeated queries or quadratic
 * work (suspects, with line numbers), duplicated blocks and unreferenced files.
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

const lineAt = (text, index) => text.slice(0, index).split("\n").length;

/* ---- 1b. functions: size, complexity, nesting, and places worth a second look ---- */
// Comments and string contents become spaces, so keywords and braces inside them are not counted. Offsets and lines are kept.
function maskJs(text) {
  let out = "", i = 0;
  const blank = (s) => s.replace(/[^\n]/g, " ");
  while (i < text.length) {
    const ch = text[i], next = text[i + 1];
    if (ch === "/" && next === "/") { const j = text.indexOf("\n", i); const end = j < 0 ? text.length : j; out += blank(text.slice(i, end)); i = end; }
    else if (ch === "/" && next === "*") { const j = text.indexOf("*/", i + 2); const end = j < 0 ? text.length : j + 2; out += blank(text.slice(i, end)); i = end; }
    else if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch) { if (text[j] === "\\") j++; if (ch !== "`" && text[j] === "\n") break; j++; }
      out += ch + blank(text.slice(i + 1, j)) + (j < text.length ? text[j] === "\n" ? "\n" : ch : "");
      i = j + 1;
    } else { out += ch; i++; }
  }
  return out;
}
function maskPy(text) {
  return text.replace(/("""[\s\S]*?"""|'''[\s\S]*?''')|#[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (m) => (m[0] === "#" ? m.replace(/[^\n]/g, " ") : m[0] + m.slice(1, -1).replace(/[^\n]/g, " ") + m[m.length - 1]));
}
const closeOf = (text, open, a, b) => { let d = 0; for (let i = open; i < text.length; i++) { if (text[i] === a) d++; else if (text[i] === b && --d === 0) return i; } return -1; };
const CX_JS = /\b(if|for|while|case|catch)\b|&&|\|\||\?\?|\?(?=[^.?:])/g;
const CX_PY = /\b(if|elif|for|while|except|and|or)\b/g;
const NOT_A_NAME = new Set(["if", "for", "while", "switch", "catch", "function", "return", "else", "do", "try", "new", "typeof", "await", "super", "constructor"]);
const QUERY_JS = /\b(fetch|axios(?:\.\w+)?|knex|prisma\.\w+\.\w+|supabase\s*\.\s*from)\s*\(|\.(query|execute|findOne|findMany|findUnique|findFirst|findById|findAll|findBy\w*|rpc|\$queryRaw\w*)\s*[(`]|\bdb\.\w+\s*\(/g;
const QUERY_PY = /\b(requests\.(get|post|put|delete)|cursor\.execute|session\.(query|execute|get)|\w+\.objects\.(get|filter|all|create))\s*\(/g;
const SCAN_JS = /\.(find|filter|includes|indexOf|some|every|findIndex|lastIndexOf)\s*\(/g;
const SORT = /\.sort\s*\(|\bsorted\s*\(/g;

/** Functions with their line span, and loops with theirs, of one file. */
function outline(f) {
  if (JS.has(f.ext)) {
    const text = maskJs(f.text);
    const fns = [], loops = [];
    const starts = [
      { re: /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)?\s*\(/g, name: (m) => m[1] },
      { re: /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*(?:async\s*)?(?:<[^>(]*>\s*)?\(/g, name: (m) => m[1], arrow: true },
      { re: /(?:^|\n)[ \t]*(?:(?:public|private|protected|static|async|override|readonly|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>(]*>\s*)?\(/g, name: (m) => m[1], method: true },
      { re: /([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?(?:function\s*)?\(/g, name: (m) => m[1], arrow: "maybe" },
    ];
    const seen = new Set();
    for (const s of starts) for (const m of text.matchAll(s.re)) {
      const name = s.name(m);
      if (s.method && (!name || NOT_A_NAME.has(name))) continue;
      const open = m.index + m[0].length - 1;
      const close = closeOf(text, open, "(", ")");
      if (close < 0) continue;
      // After the parameters: an optional return type, an optional arrow, then the body.
      const after = /^\s*(?::\s*[^={;]+?)?\s*(=>)?\s*\{/.exec(text.slice(close + 1, close + 200));
      if (!after || (s.arrow === true && !after[1]) || (s.method && after[1])) continue;
      const body = close + 1 + after[0].length - 1;
      const end = closeOf(text, body, "{", "}");
      if (end < 0 || seen.has(body)) continue;
      seen.add(body);
      const params = text.slice(open + 1, close).trim();
      fns.push({ name: name || "(匿名函数)", from: m.index + (m[0].startsWith("\n") ? 1 : 0), body, end, params: params ? params.split(",").filter((p) => p.trim()).length : 0 });
    }
    for (const m of text.matchAll(/\b(for|while)\s*\(/g)) {
      const close = closeOf(text, m.index + m[0].length - 1, "(", ")");
      if (close < 0) continue;
      const brace = /^\s*\{/.exec(text.slice(close + 1, close + 40));
      const end = brace ? closeOf(text, close + 1 + brace[0].length - 1, "{", "}") : text.indexOf("\n", close);
      if (end > 0) loops.push({ from: m.index, inner: close + 1, end, serial: true });
    }
    for (const m of text.matchAll(/\.(forEach|map|flatMap|filter|reduce|some|every|find)\s*\(/g)) {
      const open = m.index + m[0].length - 1;
      const end = closeOf(text, open, "(", ")");
      // Only a callback written in place is a loop body; `.map(fn)` is not looked into.
      if (end > 0 && /=>|\bfunction\b/.test(text.slice(open, Math.min(end, open + 120)))) loops.push({ from: m.index, inner: open + 1, end, serial: m[1] === "forEach", scan: ["filter", "some", "every", "find"].includes(m[1]) });
    }
    return { text, fns, loops };
  }
  if (f.ext === ".py") {
    const text = maskPy(f.text);
    const lines = text.split("\n");
    const offs = []; let o = 0; for (const l of lines) { offs.push(o); o += l.length + 1; }
    const indent = (l) => l.length - l.trimStart().length;
    const blockEnd = (k) => { const base = indent(lines[k]); let j = k + 1, last = k; for (; j < lines.length; j++) { if (!lines[j].trim()) continue; if (indent(lines[j]) <= base) break; last = j; } return offs[last] + lines[last].length; };
    const fns = [], loops = [];
    lines.forEach((l, k) => {
      const d = /^\s*(?:async\s+)?def\s+(\w+)\s*\(([^)]*)/.exec(l);
      if (d) fns.push({ name: d[1], from: offs[k], body: offs[k] + l.length, end: blockEnd(k), params: d[2].split(",").filter((p) => p.trim() && !/^\s*(self|cls)\s*$/.test(p)).length });
      if (/^\s*(?:async\s+)?(for|while)\b.*:\s*$/.test(l)) loops.push({ from: offs[k], inner: offs[k] + l.length, end: blockEnd(k), serial: true });
    });
    return { text, fns, loops };
  }
  return null;
}
const fnEntities = [];
for (const f of files) {
  const o = outline(f);
  if (!o) continue;
  const { text, fns, loops } = o;
  const py = f.ext === ".py";
  const line = (i) => lineAt(text, i);
  const within = (i, l) => i > l.inner && i < l.end;
  const depthAt = (i) => loops.filter((l) => within(i, l)).length;
  const suspects = [];
  const note = (kind, i) => { if (!suspects.some((s) => s.kind === kind && s.line === line(i))) suspects.push({ kind, line: line(i), at: i }); };
  for (const l of loops) {
    const outer = loops.filter((x) => x !== l && within(l.from, x));
    // A scan nested in a loop is reported as a scan, not also as a nested loop.
    if (outer.length && !l.scan) note("nested-loop", l.from);
    if (outer.length && l.scan) note("loop-linear-scan", l.from);
  }
  for (const m of text.matchAll(/\bawait\b/g)) if (loops.some((l) => l.serial && within(m.index, l))) note("loop-await", m.index);
  for (const m of text.matchAll(py ? QUERY_PY : QUERY_JS)) if (depthAt(m.index)) note("loop-query", m.index);
  if (!py) for (const m of text.matchAll(/\.(includes|indexOf|lastIndexOf|findIndex)\s*\(/g)) if (depthAt(m.index)) note("loop-linear-scan", m.index);
  if (py) for (const m of text.matchAll(/\.(index|count)\s*\(/g)) if (depthAt(m.index)) note("loop-linear-scan", m.index);
  for (const m of text.matchAll(SORT)) if (depthAt(m.index)) note("loop-sort", m.index);
  // The same line is one place: a query in a loop is the stronger reading of an await in a loop.
  const strong = new Set(suspects.filter((s) => s.kind === "loop-query").map((s) => s.line));
  const kept = suspects.filter((s) => !(s.kind === "loop-await" && strong.has(s.line)));

  let top = 0, maxDepth = 0;
  const owner = (i) => fns.filter((fn) => i >= fn.from && i <= fn.end).sort((a, b) => (a.end - a.from) - (b.end - b.from))[0];
  for (const fn of fns) {
    const body = text.slice(fn.body, fn.end + 1);
    fn.loc = body.split("\n").filter((l) => l.trim()).length;
    fn.complexity = 1 + (body.match(py ? CX_PY : CX_JS) || []).length;
    if (py) { const ind = body.split("\n").filter((l) => l.trim()).map((l) => l.length - l.trimStart().length); const base = Math.min(...ind, 0); const unit = Math.min(...ind.filter((n) => n > base).map((n) => n - base), 4); fn.depth = Math.max(0, ...ind.map((n) => Math.round((n - base) / unit))); }
    else {
      // Only blocks count as nesting: a brace after `)`, `=>`, else, try, do or finally. Object literals and JSX braces do not.
      const stack = []; let max = 0;
      for (let i = 1; i < body.length; i++) {
        if (body[i] === "{") { const before = body.slice(Math.max(0, i - 12), i).trimEnd(); stack.push(/(\)|=>|\b(else|try|do|finally))$/.test(before)); max = Math.max(max, stack.filter(Boolean).length); }
        else if (body[i] === "}") stack.pop();
      }
      fn.depth = max;
    }
    fn.suspects = kept.filter((s) => owner(s.at) === fn).map(({ kind, line: ln }) => ({ kind, line: ln }));
    top = Math.max(top, fn.complexity); maxDepth = Math.max(maxDepth, fn.depth);
  }
  const loose = kept.filter((s) => !owner(s.at)).map(({ kind, line: ln }) => ({ kind, line: ln }));
  const e = entities.find((x) => x.id === `file:${f.path}`);
  e.metrics.functions = fns.length;
  if (fns.length) { e.metrics.maxComplexity = top; e.metrics.maxDepth = maxDepth; }
  if (loose.length) e.attrs.suspects = loose;
  // Only functions someone would act on become objects of their own; the rest stay as counts on the file.
  for (const fn of fns) {
    // A wrapper around a whole module (an IIFE, a factory closure) is the file again, not a function to act on.
    const inner = fns.filter((x) => x !== fn && x.from > fn.body && x.end < fn.end);
    if (inner.length >= 5 && inner.reduce((n, x) => n + x.loc, 0) > fn.loc * 0.6) continue;
    if (fn.complexity < 10 && fn.loc < 50 && fn.depth < 4 && !fn.suspects.length) continue;
    const at = line(fn.from);
    fnEntities.push({ id: `fn:${f.path}#${fn.name}@${at}`, kind: "function", name: `${fn.name}()`, parent: `file:${f.path}`, metrics: { loc: fn.loc, complexity: fn.complexity, depth: fn.depth, params: fn.params }, ...(fn.suspects.length ? { attrs: { suspects: fn.suspects } } : {}), source: { file: f.path, line: at }, origin: "observed" });
  }
}
entities.push(...fnEntities);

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

/* ---- 2b. code nobody refers to, and code written twice ---- */
let pkgText = "";
try { pkgText = fs.readFileSync(path.join(repo, "package.json"), "utf8"); } catch (_) { /* not a Node project */ }
const imported = new Set([...fileDeps.values()].map((d) => d.to));
let unreferenced = 0;
// Only where imports were resolved well enough for a missing one to mean something.
for (const f of fileDeps.size >= files.length * 0.5 ? files : []) {
  if (!(JS.has(f.ext) || f.ext === ".py") || imported.has(f.path) || isTest(f.path)) continue;
  const base = path.posix.basename(f.path).replace(/\.[^.]+$/, "");
  // Entry points are reached from outside the code: by name, by a shebang, by a config, by the package manifest, or by a file-based router.
  if (/^(index|main|cli|app|server|setup|conftest|manage|__init__|__main__)$/.test(base) || /\.config$|\.d$|\.stories$/.test(base)) continue;
  if (f.text.startsWith("#!") || /(^|\/)(routes|pages|app|api|bin|scripts|migrations|examples?|docs?)\//.test(f.path) || !f.path.includes("/")) continue;
  if (pkgText.includes(f.path.replace(/\.[^.]+$/, "")) || pkgText.includes(base + ".")) continue;
  entities.find((x) => x.id === `file:${f.path}`).attrs.unreferenced = true;
  unreferenced++;
}
const WINDOW = 6;
const norm = files.filter((f) => !isTest(f.path) && (JS.has(f.ext) || f.ext === ".py")).map((f) => {
  const masked = (f.ext === ".py" ? maskPy(f.text) : maskJs(f.text)).split("\n");
  const rows = [];
  masked.forEach((l, k) => { const t = l.replace(/\s+/g, " ").trim(); if (t.length > 3 && !/^(import|export \{|from|\}|\)|\]|else|try|return;?)\b/.test(t) && !/^[{}()[\];,]+$/.test(t)) rows.push({ t, line: k + 1 }); });
  return { path: f.path, rows };
});
const windows = new Map();
for (const f of norm) for (let i = 0; i + WINDOW <= f.rows.length; i++) {
  const key = f.rows.slice(i, i + WINDOW).map((r) => r.t).join("\n");
  if (!windows.has(key)) windows.set(key, []);
  windows.get(key).push({ f, i });
}
const blocks = [];
const covered = new Set();
for (const list of windows.values()) {
  if (list.length < 2 || list.length > 6) continue;
  for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
    const a = list[x], b = list[y];
    if (a.f === b.f && Math.abs(a.i - b.i) < WINDOW) continue;
    if (covered.has(`${a.f.path}:${a.i}|${b.f.path}:${b.i}`)) continue;
    let s = 0; while (a.i - s - 1 >= 0 && b.i - s - 1 >= 0 && a.f.rows[a.i - s - 1].t === b.f.rows[b.i - s - 1].t) s++;
    let n = 0; while (a.i - s + n < a.f.rows.length && b.i - s + n < b.f.rows.length && a.f.rows[a.i - s + n].t === b.f.rows[b.i - s + n].t) n++;
    for (let k = 0; k < n; k++) covered.add(`${a.f.path}:${a.i - s + k}|${b.f.path}:${b.i - s + k}`);
    if (n >= 8) blocks.push({ a: a.f.path, b: b.f.path, lines: n, la: a.f.rows[a.i - s].line, lb: b.f.rows[b.i - s].line });
  }
}
blocks.sort((p, q) => q.lines - p.lines);
for (const d of blocks.slice(0, 40)) relations.push({ id: `dup:${d.a}:${d.la}~${d.b}:${d.lb}`, kind: "duplicates", from: `file:${d.a}`, to: `file:${d.b}`, label: `${d.lines} 行`, attrs: { lines: d.lines, fromLine: d.la, toLine: d.lb }, source: { file: d.a, line: d.la }, origin: "observed" });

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
console.log(`  值得单独看的函数 ${fnEntities.length} 个，疑点 ${entities.reduce((n, e) => n + ((e.attrs || {}).suspects || []).length, 0)} 处，重复代码 ${Math.min(blocks.length, 40)} 块，无人引用的文件 ${unreferenced} 个`);
console.log(`  ${history}`);
