#!/usr/bin/env node
/*
 * Ask the graph instead of looking at it: what an object is, who a change to it reaches,
 * what must hold for it, and how it runs. Meant for a coding agent to call before it edits.
 *
 *   node query.cjs atlas.graph.json <object id | file path> [about|impact|rules|model|accept|tests|deps] [--json]
 *   node query.cjs atlas.graph.json --top [--json]     what is worth doing first, with numbers
 */
const fs = require("fs");
const Atlas = require("../lib/core.cjs");

const cli = require("./cli.cjs");
const { positional, options } = cli.parse("用法：node query.cjs <图谱.json> <对象> [about|impact|rules|model|accept|tests|deps] [--json]；或 <图谱.json> --top [--json]", [], ["--json", "--top"], 1, 3);
const json = !!options["--json"];
const [file, object, what = "about"] = positional;
const key = options["--top"] ? "--top" : object;
if (options["--top"] && positional.length !== 1) throw new Error("--top 不接受对象参数");
const SOURCE = (s) => (s && s.file ? ` [${s.line ? `${s.file}:${s.line}` : s.file}]` : "");
if (file && key === "--top") {
  // The ledger: open conclusions that carry a number, by the unit of what fixing them gains.
  const g = cli.graph(file, Atlas);
  const all = Atlas.claims(g);
  const book = Atlas.ledger(g, all);
  if (json) { console.log(JSON.stringify(book, null, 1)); process.exit(0); }
  const effort = (e) => (e ? [e.files ? `动 ${e.files} 个文件` : "", e.lines ? `约 ${e.lines} 行` : ""].filter(Boolean).join("、") : "");
  const row = (c) => { const full = all.find((x) => x.id === c.id); return `  ${c.gain ? `${c.gain.text}（${c.status === "inferred" && c.gain.basis !== "estimated" ? "疑似" : Atlas.BASES[c.gain.basis]}）` : "疑似，没有数字"}  ${c.title}${effort(c.effort) ? `  · ${effort(c.effort)}` : ""}${SOURCE((full.evidence || [])[0])}\n      ${c.id}${c.at ? `  → ${c.at}` : ""}`; };
  const out = [`${g.meta.project}：先做哪个最划算（同一组里实测在前，再按每动一行换来多少；不同单位不比较）`];
  for (const grp of book.groups) out.push(`\n${grp.name}${grp.total === null ? "" : `（合计 ${grp.total}${grp.unit === "ms" ? " ms" : " 行"}）`}`, ...grp.items.slice(0, 8).map(row), ...(grp.items.length > 8 ? [`  … 另有 ${grp.items.length - 8} 条`] : []));
  if (book.suspects.length) out.push("\n疑点（按代码写法找到，没有数字：疑似 N+1、O(n²)、造轮子；确认后才参与排名）", ...book.suspects.slice(0, 8).map(row));
  if (!book.groups.length && !book.suspects.length) out.push("  没有带数字的问题，也没有性能疑点。");
  console.log(out.join("\n"));
  process.exit(0);
}
if (!file || !key || !["about", "impact", "rules", "model", "accept", "tests", "deps"].includes(what)) {
  console.error("用法：node query.cjs <图谱.json> <对象 id 或文件路径> [about|impact|rules|model|accept|tests|deps] [--json]\n      node query.cjs <图谱.json> --top [--json]");
  process.exit(2);
}
const graph = cli.graph(file, Atlas);
const id = Atlas.resolve(graph, key);
if (!id) {
  const near = Atlas.directory(graph).items.filter((x) => `${x.id} ${x.name}`.toLowerCase().includes(String(key).toLowerCase())).slice(0, 8);
  console.error(`图谱里没有 ${key}。${near.length ? `相近的对象：\n${near.map((x) => `  ${x.id}（${x.name}）`).join("\n")}` : "它可能还没有被采集。"}`);
  process.exit(1);
}
const about = Atlas.describe(graph, id);
const at = (s) => (s && s.file ? ` [${s.line ? `${s.file}:${s.line}` : s.file}]` : "");
const SAY = { proved: "已通过", refuted: "有违反", inferred: "仅推断", unchecked: "未检查" };
const VIA = { depends: "依赖", reads: "读", writes: "写", references: "引用", navigates: "跳转到", transition: "流转到", flow: "流向", grants: "授权", cochange: "常一起改", calls: "调用", hosts: "承载", represents: "即" };
const plan = what === "tests" && about.kind === "machine" ? Atlas.testPlan(graph, id) : null;
const result = what === "impact" ? Atlas.impact(graph, id) : what === "rules" ? about.claims : what === "model" ? about.model
  : what === "accept" ? about.claims.filter((c) => c.accept) : what === "tests" ? { guards: about.guards, plan } : what === "deps" ? about.packages : about;
if (json) { console.log(JSON.stringify(result, null, 1)); process.exit(0); }

const lines = [`${about.name}（${about.kindName}，${id}）${at(about.source)}${about.origin === "inferred" ? " · 推断" : ""}`];
const claimLines = (list) => list.map((c) => `  [${SAY[c.status]}] ${c.title}${at(c.evidence[0])}${c.status === "refuted" || c.status === "inferred" ? `\n      ${c.why}` : ""}`);
if (what === "about") {
  if (about.path.length) lines.push(`位置：${about.path.map((x) => x.name).join(" / ")}`);
  if (about.layer) lines.push(`分层：${about.layer}`);
  for (const r of about.roles) lines.push(`在${r.paradigm}里的角色：${r.role}`);
  if (about.located) lines.push(`所在位置是按文件路径推出的：${about.located.basis}`);
  if (about.page) lines.push(`它没有单独的档案，属于 ${about.page.name}（${about.page.id}）；下面“先知道”和“经过它的事”说的是 ${about.page.name}。`);
  if (about.facts.length) lines.push("先知道这几件事：", ...about.facts.map((f) => `  · ${f}`));
  if (about.contains) lines.push(`包含 ${about.contains} 个对象`);
  const group = (title, list) => { if (list.length) { lines.push(`${title}（${list.length}）：`); list.slice(0, 25).forEach((x) => lines.push(`  ${VIA[x.via] || x.via} ${x.name}（${x.id}）${at(x.source)}`)); if (list.length > 25) lines.push(`  … 另有 ${list.length - 25} 个`); } };
  group("它用到", about.uses);
  group("用到它的", about.usedBy);
  if (about.threads.length) { lines.push(`经过它的事（${about.threads.length}）：`); about.threads.forEach((t) => lines.push(t.ms !== undefined ? `  ${t.name}：在这里 ${t.ms}ms / 共 ${t.totalMs}ms（第 ${t.rank} 慢，共 ${t.among} 处）${t.measured ? "" : " · 估计"}，最慢的一步是 ${t.slowest.label}` : `  ${t.name}：参与 ${t.steps} 步，作为 ${t.as.join("、")}`)); }
  if (about.runs.length) lines.push(`它管着的行为模型：${about.runs.map((r) => `${r.name}（${r.id}，${r.can}）`).join("；")}`);
  const open = about.claims.filter((c) => c.status !== "proved");
  lines.push(open.length ? `需要注意（${open.length}）：` : "没有已记录的问题。", ...claimLines(open));
  if (about.model) lines.push("它有可仿真的模型：加上 model 查看状态与动作。");
} else if (what === "impact") {
  lines.push(result.length ? `改它会影响 ${result.length} 个对象（数字是隔了几层）：` : "图谱里没有任何对象依赖它。");
  result.forEach((x) => lines.push(`  ${x.distance}  ${x.name}（${x.kind}，${x.id}）${at(x.source)}`));
} else if (what === "accept") {
  lines.push(result.length ? `怎样算把它身上的问题处理完（${result.length} 条，改完后用 atlas.cjs --check 判定）：` : "它身上没有待处理的结论。");
  result.forEach((c) => lines.push(`  [${SAY[c.status]} · ${c.proof.name}] ${c.title}（${c.id}）${at(c.evidence[0])}\n      验收：${c.accept}`));
} else if (what === "tests") {
  const g = result.guards;
  if (!g) lines.push("图谱里没有采集到和它有关的测试。");
  else {
    lines.push(g.count ? `${g.count} 个测试文件引用它${g.coverage !== null ? `，行覆盖 ${Math.round(g.coverage * 100)}%（${g.report}）` : "（没有覆盖率报告：引用了不等于测到了）"}：` : "没有任何测试引用它。");
    g.tests.forEach((t) => lines.push(`  ${t.name}${t.cases ? `（${t.cases} 条用例）` : ""}${at(t.source)}`));
    if (g.unpinned.length) lines.push(`没有测试钉住的规则（${g.unpinned.length}）：`, ...g.unpinned.map((r) => `  ${r.title}`));
    if (g.transitions) lines.push(`流转：${g.transitions.walked} / ${g.transitions.total} 条有测试走过`);
  }
  if (plan && plan.ok) {
    const todo = plan.cases.filter((c) => !c.done);
    lines.push(`\n按模型算出的测试清单：${plan.cases.length} 条，其中 ${todo.length} 条还没有测试（tests.cjs 输出完整步骤）`);
    todo.forEach((c) => lines.push(`  [${c.kind === "transition" ? "流转" : c.kind === "guard" ? "前提" : "回归"}] ${c.title}\n      ${c.steps.map((x) => x.event).join(" → ") || "（起点）"}${c.reject ? ` ，然后“${c.reject.event}”应被拒绝` : ""}`));
  } else if (plan) lines.push(`\n算不出测试清单：${plan.reason}`);
} else if (what === "deps") {
  lines.push(result.length ? `它直接用到的库（${result.length}）：` : "它没有直接用到第三方库（或图谱里没有采集依赖）。");
  result.forEach((p) => lines.push(`  ${p.name}：${p.files} 个文件、${p.count} 处（${p.id}）`));
} else if (what === "rules") {
  lines.push(result.length ? `落在它身上的结论（${result.length}）：` : "没有落在它身上的规则、范式要求或问题。", ...claimLines(result));
} else if (!result) {
  lines.push("它没有可仿真的模型（需要状态、动作，以及动作的前提和对变量的修改）。");
} else {
  lines.push(`状态：${result.states.map((s) => `${s.name}${s.initial ? "（初始）" : s.final ? "（终态）" : ""}`).join("、")}`);
  if (result.vars.length) lines.push(`变量：${result.vars.map((v) => `${v.name}（${v.label}）∈ {${v.values.join(", ")}}，初值 ${v.init}`).join("；")}`);
  lines.push("动作：");
  result.actions.forEach((a) => lines.push(`  ${a.from} —${a.label}→ ${a.to}${a.guard ? `  前提：${a.guard}` : ""}${a.effect ? `  修改：${Object.entries(a.effect).map(([k, v]) => `${k} = ${v}`).join(", ")}` : ""}${at(a.source)}`));
  lines.push("这是图谱里的模型，不是真实代码；改动后重新采集。");
}
console.log(lines.join("\n"));
