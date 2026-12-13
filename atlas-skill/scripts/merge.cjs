#!/usr/bin/env node
/*
 * Bronze to silver: merge graph fragments into one graph, and write it only if it passes validation.
 * Later files are laid over earlier ones, so the agent's file can add a layer or a note to something
 * the scripts collected; values a script measured stay as measured, and attempts to change them are reported.
 * The result records which fragments it was built from (meta.inputs) and, when the output file already
 * holds an earlier graph of the same project, what that one concluded (meta.previous).
 *
 *   node merge.cjs atlas.collected.json atlas.agent.json -o atlas.graph.json
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Atlas = require("../lib/core.cjs");

const cli = require("./cli.cjs");
const { positional: inputs, options } = cli.parse("用法：node merge.cjs <输入.json> [更多输入.json] [-o 输出文件]", ["-o"], [], 1);
const out = options["-o"] || "atlas.graph.json";
cli.distinct(out, inputs);
if (!inputs.length) { console.error("用法：node merge.cjs <片段.json> [更多片段.json] -o atlas.graph.json"); process.exit(2); }

const graph = Atlas.mergeParts(inputs.map((file) => {
  const text = fs.readFileSync(file, "utf8");
  return { name: path.basename(file), digest: crypto.createHash("sha256").update(text).digest("hex").slice(0, 12), graph: cli.readJson(file) };
}));
graph.meta.generatedAt = graph.meta.generatedAt || new Date().toISOString().slice(0, 10);
// Remember what the previous run concluded, so the next page and `atlas.cjs --check` can say what changed.
try {
  const old = JSON.parse(fs.readFileSync(out, "utf8"));
  if (old.meta.project === graph.meta.project && !Atlas.validate(old).errors.length) graph.meta.previous = Atlas.snapshot(old);
} catch (_) { /* first run, or the old file is unusable: nothing to compare with */ }

const { errors } = Atlas.validate(graph);
if (errors.length) {
  console.error(`合并结果不合格，没有写入 ${out}（${errors.length} 处，修正片段后重新合并）：`);
  errors.slice(0, 40).forEach((e) => console.error(`  ✗ ${e}`));
  if (errors.length > 40) console.error(`  … 另有 ${errors.length - 40} 处`);
  process.exit(1);
}
cli.write(out, JSON.stringify(graph, null, 1), inputs);
console.log(`已合并 ${inputs.length} 个片段到 ${out}：${graph.entities.length} 个实体、${graph.relations.length} 条关系、${graph.invariants.length} 条规则、${graph.paradigms.length} 个范式声明`);
for (const c of graph.meta.conflicts || []) console.log(`  ! ${c.from} 想改写脚本实测的 ${c.id} 的 ${c.field}，已保留实测值 ${JSON.stringify(c.kept)}`);
