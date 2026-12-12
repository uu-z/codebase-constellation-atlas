#!/usr/bin/env node
/*
 * Merge graph fragments into one graph. Later files win: an entity or relation
 * with an id that already exists is laid over the earlier one, so the agent's
 * file can add a layer or a note to something the scripts collected.
 *
 *   node merge.cjs atlas.collected.json atlas.agent.json -o atlas.graph.json
 */
const fs = require("fs");
const Atlas = require("../lib/core.cjs");

const args = process.argv.slice(2);
const outAt = args.indexOf("-o");
const out = outAt >= 0 ? args[outAt + 1] : "atlas.graph.json";
const inputs = args.filter((a, i) => a !== "-o" && i !== outAt + 1);
if (!inputs.length) { console.error("用法：node merge.cjs <片段.json> [更多片段.json] -o atlas.graph.json"); process.exit(2); }

const graph = { meta: { schema: Atlas.SCHEMA }, layers: [], entities: [], relations: [], traces: [], tables: [], findings: [] };
const at = {};
for (const file of inputs) {
  const part = JSON.parse(fs.readFileSync(file, "utf8"));
  Object.assign(graph.meta, part.meta || {});
  for (const key of ["layers", "entities", "relations", "traces", "tables", "findings"]) {
    at[key] = at[key] || new Map();
    for (const item of part[key] || []) {
      const old = at[key].get(item.id);
      if (!old) { at[key].set(item.id, item); graph[key].push(item); continue; }
      for (const [k, v] of Object.entries(item)) old[k] = (k === "metrics" || k === "attrs") && old[k] ? { ...old[k], ...v } : v;
    }
  }
}
graph.meta.schema = Atlas.SCHEMA;
graph.meta.generatedAt = graph.meta.generatedAt || new Date().toISOString().slice(0, 10);
fs.writeFileSync(out, JSON.stringify(graph, null, 1));
console.log(`已合并 ${inputs.length} 个片段到 ${out}：${graph.entities.length} 个实体、${graph.relations.length} 条关系`);
