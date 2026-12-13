#!/usr/bin/env node
/* Gold: build the offline atlas.html from one or more validated graph files. It only reads graphs, never writes one. */
const fs = require("fs");
const Atlas = require("../lib/core.cjs");
const page = require("./page.cjs");

const args = process.argv.slice(2);
const outAt = args.indexOf("-o");
const out = outAt >= 0 ? args[outAt + 1] : "atlas.html";
const inputs = args.filter((a, i) => a !== "-o" && (outAt < 0 || i !== outAt + 1));
if (!inputs.length) {
  console.error("用法：node build.cjs <图谱.json> [更多图谱.json] -o atlas.html");
  process.exit(2);
}
const graphs = inputs.map((file) => {
  const graph = JSON.parse(fs.readFileSync(file, "utf8"));
  const check = Atlas.validate(graph);
  if (check.errors.length) {
    console.error(`${file} 不合格，先运行 validate.cjs 修正：\n  ${check.errors.slice(0, 5).join("\n  ")}`);
    process.exit(1);
  }
  return graph;
});
const html = page(graphs);
fs.writeFileSync(out, html);
console.log(`已生成 ${out}（${graphs.map((g) => g.meta.project).join("、")}，${Math.round(html.length / 1024)} KB）`);
