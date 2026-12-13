#!/usr/bin/env node
/*
 * Export a state machine and its rules as a TLA+ module, for TLC to check
 * larger ranges, fairness or several machines together.
 *
 *   node export-tla.cjs atlas.graph.json [状态机 id] -o Order.tla
 */
const fs = require("fs");
const Atlas = require("../lib/core.cjs");

const args = process.argv.slice(2);
const outAt = args.indexOf("-o");
const out = outAt >= 0 ? args[outAt + 1] : null;
const [file, wanted] = args.filter((a, i) => a !== "-o" && (outAt < 0 || i !== outAt + 1));
if (!file) { console.error("用法：node export-tla.cjs <图谱.json> [状态机 id] -o <输出.tla>"); process.exit(2); }
const graph = JSON.parse(fs.readFileSync(file, "utf8"));
const machines = graph.entities.filter((e) => e.kind === "machine");
if (!machines.length) { console.error("图谱里没有状态机（machine），没有可导出的内容。"); process.exit(1); }
const id = wanted || machines[0].id;
let text;
try { text = Atlas.toTLA(graph, id); } catch (e) { console.error(`无法导出 ${id}：${e.message}`); process.exit(1); }
if (out) { fs.writeFileSync(out, text); console.log(`已导出 ${id} → ${out}（模块名要与文件名一致，TLC 配置见文件末尾的注释）`); }
else process.stdout.write(text);
