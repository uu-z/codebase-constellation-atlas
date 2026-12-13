#!/usr/bin/env node
/*
 * Gold: compile one state machine of a graph into a standalone, offline prototype page.
 * The page runs the same model the rule checker explores: click an action to take a step.
 *
 *   node simulate.cjs atlas.graph.json [状态机 id] -o order.sim.html
 */
const fs = require("fs");
const Atlas = require("../lib/core.cjs");
const page = require("./page.cjs");

const cli = require("./cli.cjs");
const { positional: [file, wanted], options } = cli.parse("用法：node simulate.cjs <图谱.json> [状态机 id] [-o 输出文件]", ["-o"], [], 1, 2);
const out = options["-o"] || "atlas.sim.html";
if (out) cli.distinct(out, [file]);
if (!file) { console.error("用法：node simulate.cjs <图谱.json> [状态机 id] -o <输出.html>"); process.exit(2); }
const graph = cli.graph(file, Atlas);
const check = Atlas.validate(graph);
if (check.errors.length) { console.error(`${file} 不合格，先运行 validate.cjs 修正：\n  ${check.errors.slice(0, 5).join("\n  ")}`); process.exit(1); }
const machines = graph.entities.filter((e) => e.kind === "machine");
if (!machines.length) { console.error("图谱里没有状态机（machine），没有可仿真的模型。先把这块功能的状态和动作采集进图谱。"); process.exit(1); }
const id = wanted || machines[0].id;
const sim = Atlas.simulator(graph, id);
if (!sim.ok) { console.error(`无法仿真 ${id}：${sim.reason}`); process.exit(1); }
const html = page([Atlas.machineSlice(graph, id)]);
cli.write(out, html, [file]);
console.log(`已生成 ${out}（${sim.machine.name}，${Math.round(html.length / 1024)} KB）。仿真的是图谱里的模型，不是真实代码。`);
