#!/usr/bin/env node
/*
 * Step 1, 2 and 7 of the collection: everything that can be counted instead of
 * judged. Emits files, modules, import dependencies, sizes, complexity, change
 * frequency and co-change pairs as a graph fragment; and per function its size,
 * complexity and nesting, the loops that may hide repeated queries or quadratic
 * work (suspects, with line numbers), duplicated blocks and unreferenced files.
 * Tests: which test file refers to which code, how many cases and skipped cases, and line coverage when the
 * repository already holds a report. Dependencies: the libraries the manifests declare and the code imports,
 * and functions that look like general-purpose parts a library already provides. Nothing is run or fetched.
 *
 *   node collect.cjs <repo> [-o atlas.collected.json] [--days 365]
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const cli = require("./cli.cjs");
const { positional: [target], options } = cli.parse("用法：node collect.cjs <项目目录> [-o 输出.json] [--days 365] [--exclude 目录]", ["-o", "--days", "--exclude"], [], 1, 1);
const repo = fs.realpathSync(path.resolve(target));
if (!fs.statSync(repo).isDirectory()) throw new Error("项目路径必须是目录");
const out = options["-o"] || "atlas.collected.json";
const days = Number(options["--days"] || "365");
const excluded = options["--exclude"] ? path.resolve(options["--exclude"]) : null;
const skipPath = (p) => excluded && (p === excluded || p.startsWith(excluded + path.sep));

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", "out", "coverage", "vendor", ".next", ".nuxt", ".cache", "target", "__pycache__", ".venv", "venv", ".turbo", ".output", "tmp"]);
const JS = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"]);
const CODE = new Set([...JS, ".py", ".go", ".rs", ".java", ".rb", ".php", ".cs", ".kt", ".swift", ".vue", ".svelte"]);
const rel = (p) => path.relative(repo, p).split(path.sep).join("/");

/* ---- 1. inventory ---- */
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || skipPath(path.join(dir, entry.name))) continue;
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
// Test cases and the ones switched off, counted from how the common runners are written.
const countCases = (f) => {
  const n = (re) => (f.text.match(re) || []).length;
  if (f.ext === ".py") return { cases: n(/^[ \t]*(?:async\s+)?def\s+test_\w*\s*\(/gm), skipped: n(/@(?:pytest\.mark\.(?:skip|skipif|xfail)|unittest\.skip\w*)\b/g) };
  const skipped = n(/\b(?:it|test|describe)\.(?:skip|todo)\s*[(.`]|\bx(?:it|test|describe)\s*\(/g);
  return { cases: n(/(?:^|[^.\w])(?:it|test)(?:\.(?:only|each|concurrent|skip|todo))?\s*[(`]/g), skipped };
};
for (const f of files) {
  const t = isTest(f.path) ? countCases(f) : null;
  entities.push({ id: `file:${f.path}`, kind: "file", name: shortName(f.path), parent: `mod:${moduleOf(f.path)}`, metrics: { loc: f.loc, complexity: f.complexity, ...(t ? { cases: t.cases, ...(t.skipped ? { skipped: t.skipped } : {}) } : {}) }, attrs: { lang: f.ext.slice(1), ...(t ? { test: true } : {}) }, source: { file: f.path }, origin: "observed" });
}

/* ---- 1a. dependencies declared in the manifests ---- */
const readText = (name) => { try { return fs.readFileSync(path.join(repo, name), "utf8"); } catch (_) { return ""; } };
const readJson = (name) => { try { return JSON.parse(readText(name)); } catch (_) { return null; } };
const pkgJson = readJson("package.json");
const declared = new Map();
const declare = (name, version, dev, manifest, ecosystem) => {
  if (declared.has(name)) return;
  const text = readText(manifest);
  const at = text.indexOf(ecosystem === "npm" ? `"${name}"` : name);
  declared.set(name, { name, version: version || null, dev, ecosystem, source: { file: manifest, ...(at >= 0 ? { line: lineAt(text, at) } : {}) } });
};
if (pkgJson) {
  for (const [key, dev] of [["dependencies", false], ["peerDependencies", false], ["optionalDependencies", false], ["devDependencies", true]]) for (const [name, v] of Object.entries(pkgJson[key] || {})) declare(name, String(v), dev, "package.json", "npm");
}
// A folder with a manifest of its own (an example, a website, a workspace package) declares for the files under it.
const nested = [];
(function find(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || skipPath(path.join(dir, entry.name))) continue;
    if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith(".")) find(path.join(dir, entry.name)); continue; }
    if (entry.name !== "package.json" || dir === repo) continue;
    const j = readJson(rel(path.join(dir, entry.name)));
    if (j) nested.push({ dir: rel(dir), file: rel(path.join(dir, entry.name)), names: new Set(["dependencies", "peerDependencies", "optionalDependencies", "devDependencies"].flatMap((k) => Object.keys(j[k] || {}))) });
  }
})(repo);
const pyName = (n) => n.toLowerCase().replace(/[-_.]+/g, "-");
for (const line of readText("requirements.txt").split("\n")) { const m = /^\s*([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*((?:[=<>!~]=?|===)\s*[\w.*]+)?/.exec(line); if (m && !line.trim().startsWith("#")) declare(pyName(m[1]), m[2] ? m[2].replace(/\s+/g, "") : null, false, "requirements.txt", "python"); }
{ const block = /\bdependencies\s*=\s*\[([\s\S]*?)\]/.exec(readText("pyproject.toml")); if (block) for (const m of block[1].matchAll(/["']([A-Za-z0-9][\w.-]*)\s*([^"']*)["']/g)) declare(pyName(m[1]), m[2].trim() || null, false, "pyproject.toml", "python"); }
// General-purpose parts that libraries already provide, and the libraries a project may already have for them.
const WHEELS = [
  { re: /^(debounce|throttle)$/i, what: "防抖或节流", libs: ["lodash", "lodash-es", "lodash.debounce", "lodash.throttle", "es-toolkit", "radash", "underscore", "throttle-debounce"] },
  { re: /^(deepClone|cloneDeep|deepCopy)$/i, what: "深拷贝", libs: ["lodash", "lodash-es", "lodash.clonedeep", "es-toolkit", "radash", "rfdc", "klona"] },
  { re: /^(deepMerge|mergeDeep)$/i, what: "深合并", libs: ["lodash", "lodash-es", "lodash.merge", "deepmerge", "es-toolkit", "defu"] },
  { re: /^(deepEqual|isEqual|isDeepEqual)$/i, what: "深比较", libs: ["lodash", "lodash-es", "lodash.isequal", "fast-deep-equal", "es-toolkit", "dequal"] },
  { re: /^(groupBy|uniqBy|sortBy|chunk|flattenDeep|keyBy|partition)$/, what: "集合处理", libs: ["lodash", "lodash-es", "es-toolkit", "radash", "remeda", "ramda"] },
  { re: /^(uuid|uuidv4|generateUuid|generateUUID)$/, what: "生成 UUID", libs: ["uuid", "nanoid"] },
  { re: /^(retry|withRetry|retryWithBackoff|exponentialBackoff)$/i, what: "失败重试", libs: ["p-retry", "async-retry", "retry", "radash", "tenacity", "backoff"] },
  { re: /^(formatDate|parseDate|formatDuration|timeAgo|formatRelativeTime)$/i, what: "日期处理", libs: ["date-fns", "dayjs", "luxon", "moment", "python-dateutil", "arrow", "pendulum"] },
  { re: /^(parseQuery|parseQueryString|stringifyQuery|buildQueryString)$/i, what: "解析查询串", libs: ["qs", "query-string"] },
  { re: /^(parseArgs|parseArgv|parseCliArgs)$/i, what: "解析命令行参数", libs: ["yargs", "commander", "minimist", "cac", "meow", "click", "typer"] },
  { re: /^(slugify|kebabCase|camelCase|snakeCase|pascalCase)$/, what: "字符串格式转换", libs: ["lodash", "lodash-es", "change-case", "slugify", "es-toolkit", "scule", "python-slugify"] },
  { re: /^(escapeHtml|sanitizeHtml|stripTags)$/i, what: "HTML 转义或清洗", libs: ["dompurify", "sanitize-html", "escape-html", "he", "bleach"] },
  { re: /^(memoize|memoise|lruCache|createLruCache|LRUCache)$/, what: "缓存或记忆化", libs: ["lru-cache", "lodash", "lodash-es", "memoize-one", "micro-memoize", "p-memoize", "quick-lru", "cachetools"] },
  { re: /^(classNames|classnames|cx|clsx)$/, what: "拼接 class 名", libs: ["clsx", "classnames"] },
];
const wheelOf = (name) => { const w = WHEELS.find((x) => x.re.test(name)); if (!w) return null; const have = w.libs.find((l) => declared.has(l)); return { what: w.what, ...(have ? { have: `pkg:${have}` } : {}) }; };

function lineAt(text, index) { return text.slice(0, index).split("\n").length; }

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
const fnSpan = new Map();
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
    const wheel = !isTest(f.path) && fn.loc >= 4 && fn.name ? wheelOf(fn.name) : null;
    if (wheel) fn.suspects.push({ kind: "wheel", line: line(fn.from), ...wheel });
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
    // The id must survive lines shifting, or every edit above a function would look like one problem fixed and another added.
    const nth = fns.filter((x) => x.name === fn.name && x.from < fn.from).length;
    const fid = `fn:${f.path}#${fn.name}${nth ? `~${nth + 1}` : ""}`;
    fnSpan.set(fid, [at, line(fn.end)]);
    fnEntities.push({ id: fid, kind: "function", name: `${fn.name}()`, parent: `file:${f.path}`, metrics: { loc: fn.loc, complexity: fn.complexity, depth: fn.depth, params: fn.params }, ...(fn.suspects.length ? { attrs: { suspects: fn.suspects } } : {}), source: { file: f.path, line: at }, origin: "observed" });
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
// What an import names when it is not a file of the project: a library, unless it is part of the language runtime.
const NODE_BUILTINS = new Set("assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl stream string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib test".split(" "));
const PY_STDLIB = new Set("abc argparse array ast asyncio base64 bisect builtins calendar collections concurrent configparser contextlib copy csv ctypes dataclasses datetime decimal difflib dis email enum errno fnmatch fractions functools gc getpass gettext glob gzip hashlib heapq hmac html http importlib inspect io ipaddress itertools json keyword linecache locale logging lzma math mimetypes multiprocessing numbers operator os pathlib pickle platform pprint queue random re sched secrets select shlex shutil signal site smtplib socket sqlite3 ssl stat statistics string struct subprocess sys tempfile textwrap threading time timeit tkinter token tokenize traceback types typing unicodedata unittest urllib uuid warnings weakref xml zipfile zlib zoneinfo __future__ typing_extensions".split(" "));
const ownName = pkgJson && pkgJson.name;
const pkgUses = new Map();
// `export ... from` passes a file's contents on: whoever imports the passing file reaches the original too.
const reexports = new Map();
const usePkg = (from, name, line, ecosystem) => {
  const key = `${from}>${name}`;
  const cur = pkgUses.get(key);
  if (cur) cur.count += 1; else pkgUses.set(key, { from, name, line, count: 1, ecosystem });
};
const npmName = (spec) => {
  if (/^[./~#]|^@\/|^[a-z]+:/i.test(spec) && !spec.startsWith("node:")) return null;
  if (spec.startsWith("node:") || aliases.some((a) => (a.wild ? spec.startsWith(a.head) : spec === a.head))) return null;
  const parts = spec.split("/");
  const name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  return !name || NODE_BUILTINS.has(name) || name === ownName || !/^(@[\w.-]+\/)?[\w.-]+$/.test(name) ? null : name;
};
for (const f of files) {
  if (JS.has(f.ext)) {
    const patterns = [/(?:^|[\s;])(import|export)\s+(type\s+)?[^'"`;]*?from\s*['"]([^'"]+)['"]/g, /(?:^|[\s;])(import)\s*()['"]([^'"]+)['"]/g, /\b(require|import)\s*\(\s*()['"]([^'"]+)['"]\s*\)/g];
    for (const re of patterns) for (const m of f.text.matchAll(re)) {
      const to = resolveJs(f.path, m[3]), at = lineAt(f.text, m.index + m[0].indexOf(m[3]));
      if (to) { addDep(f.path, to, at, !!m[2]); if (m[1] === "export" && to !== f.path) { if (!reexports.has(f.path)) reexports.set(f.path, new Set()); reexports.get(f.path).add(to); } }
      else { const name = npmName(m[3]); if (name) usePkg(f.path, name, at, "npm"); }
    }
  } else if (f.ext === ".py") {
    for (const m of f.text.matchAll(/^[ \t]*(?:from\s+([.\w]+)\s+import|import\s+([\w.]+))/gm)) {
      const spec = m[1] || m[2], to = resolvePy(f.path, spec);
      if (to) addDep(f.path, to, lineAt(f.text, m.index), false);
      else if (!spec.startsWith(".") && !PY_STDLIB.has(spec.split(".")[0])) usePkg(f.path, pyName(spec.split(".")[0]), lineAt(f.text, m.index), "python");
    }
  }
}
/* ---- 2a. libraries: one object each, and who uses it ---- */
const lock = readJson("package-lock.json");
const versions = new Map();
for (const [key, v] of Object.entries((lock && lock.packages) || {})) {
  const at = key.lastIndexOf("node_modules/");
  if (at < 0 || !v || !v.version) continue;
  const name = key.slice(at + 13);
  if (!versions.has(name)) versions.set(name, new Set());
  versions.get(name).add(v.version);
}
const outdated = readJson("npm-outdated.json") || {};
const audit = ((readJson("npm-audit.json") || {}).vulnerabilities) || {};
const used = new Map();
for (const u of pkgUses.values()) if (!used.has(u.name)) used.set(u.name, u);
for (const name of new Set([...declared.keys(), ...used.keys()])) {
  const d = declared.get(name), u = used.get(name);
  // Declared by the manifest of the folder every use sits in, not by the project's own.
  const local = d ? null : nested.find((n) => n.names.has(name) && [...pkgUses.values()].filter((x) => x.name === name).every((x) => x.from.startsWith(`${n.dir}/`)));
  const vs = versions.has(name) ? [...versions.get(name)].sort() : [];
  entities.push({
    id: `pkg:${name}`, kind: "package", name,
    attrs: { ecosystem: (d || u).ecosystem, declared: !!(d || local), ...(local ? { manifest: local.file } : {}), ...(d && d.version ? { version: d.version } : {}), ...(d && d.dev ? { dev: true } : {}), ...(vs.length > 1 ? { versions: vs } : {}), ...(outdated[name] && outdated[name].latest ? { latest: outdated[name].latest } : {}), ...(audit[name] && audit[name].severity ? { advisory: audit[name].severity } : {}) },
    source: d ? d.source : { file: u.from, line: u.line }, origin: "observed",
  });
}
for (const u of pkgUses.values()) relations.push({ id: `use:${u.from}>${u.name}`, kind: "uses", from: `file:${u.from}`, to: `pkg:${u.name}`, attrs: { count: u.count }, source: { file: u.from, line: u.line }, origin: "observed" });
/* ---- 2c. tests: which test file refers to which code ---- */
let verifies = 0;
const reached = new Set();
for (const d of fileDeps.values()) {
  if (!isTest(d.from) || isTest(d.to)) continue;
  // The file the test imports, and what that file only passes on from elsewhere.
  const queue = [{ to: d.to, via: null }];
  while (queue.length) {
    const { to, via } = queue.shift();
    const key = `${d.from}>${to}`;
    if (reached.has(key) || isTest(to)) continue;
    reached.add(key);
    relations.push({ id: `ver:${key}`, kind: "verifies", from: `file:${d.from}`, to: `file:${to}`, ...(via ? { attrs: { via: `file:${via}` } } : {}), source: { file: d.from, line: d.line }, origin: "observed" });
    verifies++;
    for (const next of reexports.get(to) || []) queue.push({ to: next, via: to });
  }
}
/* ---- 2d. coverage, only from a report that is already in the repository ---- */
let coverageFrom = null;
const hits = new Map();
const mark = (p, ln, n) => { if (!hits.has(p)) hits.set(p, new Map()); const m = hits.get(p); m.set(ln, (m.get(ln) || 0) + n); };
const local = (p) => { const q = p.split(path.sep).join("/"); if (known.has(q)) return q; const r = path.isAbsolute(p) ? rel(p) : q.replace(/^\.\//, ""); if (known.has(r)) return r; return [...known].find((k) => q.endsWith(`/${k}`)) || null; };
for (const name of ["coverage/lcov.info", "lcov.info"]) {
  const text = readText(name);
  if (!text) continue;
  let cur = null;
  for (const l of text.split("\n")) {
    if (l.startsWith("SF:")) cur = local(l.slice(3).trim());
    else if (cur && l.startsWith("DA:")) { const [ln, n] = l.slice(3).split(","); mark(cur, Number(ln), Number(n)); }
  }
  coverageFrom = name;
  break;
}
if (!coverageFrom) {
  const final = readJson("coverage/coverage-final.json");
  if (final) {
    for (const [p, data] of Object.entries(final)) { const cur = local(p); if (cur) for (const [id, loc] of Object.entries(data.statementMap || {})) mark(cur, loc.start.line, (data.s || {})[id] || 0); }
    coverageFrom = "coverage/coverage-final.json";
  }
}
const rate = (m, from, to) => { let all = 0, hit = 0; for (const [ln, n] of m) if (ln >= from && ln <= to) { all++; if (n > 0) hit++; } return all ? Math.round((hit / all) * 1000) / 1000 : null; };
if (coverageFrom) {
  for (const e of entities) {
    const m = hits.get(e.source.file);
    if (!m || (e.kind !== "file" && e.kind !== "function")) continue;
    const span = e.kind === "file" ? [1, Infinity] : fnSpan.get(e.id);
    const r = span ? rate(m, span[0], span[1]) : null;
    if (r === null) continue;
    e.metrics.coverage = r;
    e.attrs = { ...(e.attrs || {}), coverageFrom };
  }
} else {
  // Cobertura gives a rate per file, which is all that is read from it.
  const xml = readText("coverage.xml");
  for (const m of xml.matchAll(/<class\b[^>]*\bfilename="([^"]+)"[^>]*\bline-rate="([\d.]+)"/g)) {
    const p = local(m[1]);
    const e = p && entities.find((x) => x.id === `file:${p}`);
    if (e) { e.metrics.coverage = Number(m[2]); e.attrs.coverageFrom = "coverage.xml"; coverageFrom = "coverage.xml"; }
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
const pkgText = readText("package.json");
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

cli.write(out, JSON.stringify({ meta, entities, relations }, null, 1), files.map((f) => path.join(repo, f.path)));
console.log(`已写入 ${out}`);
console.log(`  文件 ${files.length} 个，模块 ${modules.size} 个（按目录第 ${depth} 级划分）`);
console.log(`  文件间引用 ${fileDeps.size} 条，模块间依赖 ${modDeps.size} 条`);
console.log(`  值得单独看的函数 ${fnEntities.length} 个，疑点 ${entities.reduce((n, e) => n + ((e.attrs || {}).suspects || []).length, 0)} 处，重复代码 ${Math.min(blocks.length, 40)} 块，无人引用的文件 ${unreferenced} 个`);
console.log(`  测试文件 ${files.filter((f) => isTest(f.path)).length} 个，“谁验证谁” ${verifies} 条，${coverageFrom ? `覆盖率读自 ${coverageFrom}` : "没有找到覆盖率报告"}`);
console.log(`  库 ${declared.size + [...used.keys()].filter((n) => !declared.has(n)).length} 个（清单里声明 ${declared.size} 个），引用 ${pkgUses.size} 条`);
console.log(`  ${history}`);
