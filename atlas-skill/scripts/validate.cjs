#!/usr/bin/env node
/*
 * Check a graph against the fixed structure, then report what the detectors
 * found and which diagrams it can already be projected into.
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
console.log(`  实体 ${graph.entities.length}：${kinds.entities.map((k) => `${k.kind} ${k.n}`).join("、")}`);
console.log(`  关系 ${graph.relations.length}：${kinds.relations.map((k) => `${k.kind} ${k.n}`).join("、")}`);
console.log(`  轨迹 ${(graph.traces || []).length}，规则表 ${(graph.tables || []).length}`);
warnings.forEach((w) => console.log(`  ! ${w}`));

const findings = Atlas.mergeFindings(graph);
const auto = findings.filter((f) => f.auto);
console.log(`\n发现 ${findings.length} 个：检测器算出 ${auto.length} 个，agent 判断 ${findings.length - auto.length} 个`);
for (const f of findings) console.log(`  [${f.severity}] ${f.auto ? (f.annotated ? "检测器+解读" : "检测器") : "agent"} · ${f.title}`);
const bare = auto.filter((f) => !f.annotated);
if (bare.length) console.log(`\n其中 ${bare.length} 个检测器发现还没有 agent 的解读。读一下出处，在 findings 里用同一个 detector 和 targets 补上针对这个项目的 why 与 fix。`);

const ready = [], missing = [];
for (const c of Atlas.CATALOG.cells) {
  const a = Atlas.available(graph, c.id);
  if (a.state === "ready") ready.push(c.chart);
  else if (a.state === "missing") missing.push(`${c.chart}：还缺 ${a.missing}`);
}
console.log(`\n可出图 ${ready.length} 种：${ready.join("、")}`);
if (missing.length) { console.log("补充数据后可出图："); missing.forEach((m) => console.log(`  - ${m}`)); }
