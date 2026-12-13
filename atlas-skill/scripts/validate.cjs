#!/usr/bin/env node
/*
 * Check a graph against the fixed structure, then report what the detectors
 * found, what the rule checker proved or refuted, how it aligns with the paradigms it declares,
 * and which diagrams it can be projected into.
 *
 *   node validate.cjs atlas.graph.json
 */
const fs = require("fs");
const Atlas = require("../lib/core.cjs");

const file = process.argv[2];
if (!file) { console.error("用法：node validate.cjs <图谱.json>"); process.exit(2); }
const graph = JSON.parse(fs.readFileSync(file, "utf8"));
const { errors, warnings } = Atlas.validate(graph);
if (errors.length) {
  console.log(`不合格：${errors.length} 处错误（修正后重新运行）`);
  errors.slice(0, 40).forEach((e) => console.log(`  ✗ ${e}`));
  if (errors.length > 40) console.log(`  … 另有 ${errors.length - 40} 处`);
  process.exit(1);
}
const kinds = Atlas.kindsIn(graph);
console.log(`合格：${graph.meta.project}`);
if (graph.meta.dirty) console.log("  ! 采集时工作区有未提交的改动：出处的行号对应的是当时的文件，不完全是 meta.commit 那个版本");
console.log(`  实体 ${graph.entities.length}：${kinds.entities.map((k) => `${k.kind} ${k.n}`).join("、")}`);
console.log(`  关系 ${graph.relations.length}：${kinds.relations.map((k) => `${k.kind} ${k.n}`).join("、")}`);
console.log(`  轨迹 ${(graph.traces || []).length}，规则表 ${(graph.tables || []).length}`);
if ((graph.meta.inputs || []).length) console.log(`  来源：${graph.meta.inputs.map((i) => `${i.file}（${i.by}，${i.items} 项${i.digest ? `，${i.digest}` : ""}）`).join(" + ")}`);
else console.log("  ! 图谱没有记录来源（meta.inputs）：用 merge.cjs 合并片段会自动记录");
warnings.forEach((w) => console.log(`  ! ${w}`));

const findings = Atlas.mergeFindings(graph);
const auto = findings.filter((f) => f.auto);
console.log(`\n发现 ${findings.length} 个：检测器算出 ${auto.length} 个，agent 判断 ${findings.length - auto.length} 个`);
for (const f of findings) console.log(`  [${f.severity}] ${f.auto ? (f.annotated ? "检测器+解读" : "检测器") : "agent"} · ${f.title}`);
const plain = auto.filter((f) => !f.annotated);
if (plain.length) console.log(`\n其中 ${plain.length} 个检测器发现还没有 agent 的解读。读一下出处，在 findings 里用同一个 detector 和 targets 补上针对这个项目的 why 与 fix。`);

const rules = Atlas.claims(graph).filter((c) => c.rule);
const WORD = { proved: "已穷举通过", refuted: "有反例", unchecked: "未检查" };
const machines = graph.entities.filter((e) => e.kind === "machine");
console.log(`\n规则 ${rules.length} 条${machines.length ? "" : "（图谱里没有状态机，暂无可穷举验证的对象）"}`);
for (const c of rules) {
  console.log(`  [${WORD[c.status]}] ${c.title}${c.status === "unchecked" ? `：${c.reason}` : `（${c.explored} 种情况）`}`);
  if (c.counterexample) console.log(`      反例：${c.counterexample.map((s) => `${s.label ? `—${s.label}→ ` : ""}${s.name}`).join(" ")}`);
}
const bare = machines.filter((m) => !rules.some((c) => c.scope === m.id));
if (bare.length) console.log(`  ${bare.length} 个状态机还没有任何规则：${bare.map((m) => m.name).join("、")}`);

const aligned = Atlas.alignment(graph);
const SAY = { proved: "已对齐", refuted: "有违反", unchecked: "未检查" };
console.log(`\n范式对齐 ${aligned.length} 个${aligned.length ? "" : "（没有声明任何范式的角色）"}`);
for (const a of aligned) {
  console.log(`  ${a.name}：${a.roles.map((r) => `${r.name} ${r.members.length}`).join("、")}`);
  for (const r of a.rules) {
    console.log(`    [${SAY[r.status]}] ${r.name}${r.status === "unchecked" ? `：${r.reason}` : r.status === "proved" ? `（${r.checked} ${r.unit}）` : ""}`);
    r.hits.slice(0, 5).forEach((h) => console.log(`        ${h.text}`));
    if (r.hits.length > 5) console.log(`        … 另有 ${r.hits.length - 5} 处`);
  }
}
const open = Atlas.openParadigms(graph);
if (open.length) console.log(`  还可对照：${open.map((p) => p.name).join("、")}（没有声明角色，不下结论）`);

const ready = [], missing = [];
for (const [id, r] of Object.entries(Atlas.RECIPES)) {
  const a = Atlas.available(graph, id);
  if (a.state === "ready") ready.push(r.name);
  else if (a.state === "missing") missing.push(`${r.name}：还缺 ${a.missing}`);
}
console.log(`\n可出图 ${ready.length} 种：${ready.join("、")}`);
if (missing.length) { console.log("补充数据后可出图："); missing.forEach((m) => console.log(`  - ${m}`)); }
