#!/usr/bin/env node
/* Gold: build the offline atlas.html from one or more validated graph files. It only reads graphs, never writes one. */
const fs = require("fs");
const Atlas = require("../lib/core.cjs");
const page = require("./page.cjs");

const cli = require("./cli.cjs");
const { positional: inputs, options } = cli.parse("用法：node build.cjs <输入.json> [更多输入.json] [-o 输出文件]", ["-o"], [], 1);
const out = options["-o"] || "atlas.html";
cli.distinct(out, inputs);
if (!inputs.length) {
  console.error("用法：node build.cjs <图谱.json> [更多图谱.json] -o atlas.html");
  process.exit(2);
}
const graphs = inputs.map((file) => {
  const graph = cli.graph(file, Atlas);
  const check = Atlas.validate(graph);
  if (check.errors.length) {
    console.error(`${file} 不合格，先运行 validate.cjs 修正：\n  ${check.errors.slice(0, 5).join("\n  ")}`);
    process.exit(1);
  }
  return graph;
});
const html = page(graphs);
cli.write(out, html, inputs);
console.log(`已生成 ${out}（${graphs.map((g) => g.meta.project).join("、")}，${Math.round(html.length / 1024)} KB）`);
