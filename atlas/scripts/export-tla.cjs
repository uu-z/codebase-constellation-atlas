#!/usr/bin/env node
/*
 * Export a state machine and its rules as a TLA+ module, for TLC to check
 * larger ranges, fairness or several machines together.
 *
 *   node export-tla.cjs atlas.graph.json [状态机 id] -o Order.tla
 */
const fs = require("fs");
const Atlas = require("../lib/core.cjs");

const cli = require("./cli.cjs");
const { positional: [file, wanted], options } = cli.parse("用法：node export-tla.cjs <图谱.json> [状态机 id] [-o 输出文件]", ["-o"], [], 1, 2);
const out = options["-o"] || null;
if (out) cli.distinct(out, [file]);
if (!file) { console.error("用法：node export-tla.cjs <图谱.json> [状态机 id] -o <输出.tla>"); process.exit(2); }
const graph = cli.graph(file, Atlas);
const machines = graph.entities.filter((e) => e.kind === "machine");
if (!machines.length) { console.error("图谱里没有状态机（machine），没有可导出的内容。"); process.exit(1); }
const id = wanted || machines[0].id;
let text;
try { text = Atlas.toTLA(graph, id); } catch (e) { console.error(`无法导出 ${id}：${e.message}`); process.exit(1); }
if (out) { cli.write(out, text, [file]); console.log(`已导出 ${id} → ${out}（模块名要与文件名一致，TLC 配置见文件末尾的注释）`); }
else process.stdout.write(text);
