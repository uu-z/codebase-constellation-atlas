#!/usr/bin/env node
/*
 * Gold, read-only: the tests a machine calls for, worked out from its model. The fewest paths that take every
 * transition once, one refusal per guard, one path per counterexample; cases collected tests already cover are
 * marked done. The steps are framework-neutral: a coding agent turns them into the project's own test style.
 *
 *   node tests.cjs atlas.graph.json [machine id] [--all] [--json]
 */
const fs = require("fs");
const Atlas = require("../lib/core.cjs");

const cli = require("./cli.cjs");
const { positional: [file, key], options } = cli.parse("用法：node tests.cjs <图谱.json> [状态机 id] [--all] [--json]", [], ["--all", "--json"], 1, 2);
const json = !!options["--json"], every = !!options["--all"];
if (!file) { console.error("用法：node tests.cjs <图谱.json> [状态机 id] [--all 连已有测试的也列出] [--json]"); process.exit(2); }
const graph = cli.graph(file, Atlas);
const errors = Atlas.validate(graph).errors;
if (errors.length) { console.error(`图谱不合格（${errors.length} 处），先用 validate.cjs 修正。`); process.exit(1); }
const ids = key ? [Atlas.resolve(graph, key)] : graph.entities.filter((e) => e.kind === "machine").map((e) => e.id);
if (key && !ids[0]) { console.error(`图谱里没有 ${key}`); process.exit(1); }
const plans = ids.map((id) => ({ id, plan: Atlas.testPlan(graph, id) }));
if (json) { console.log(JSON.stringify(plans.map((p) => p.plan), null, 1)); process.exit(0); }
if (!plans.length) { console.log("图谱里没有状态机，算不出测试清单。先把这块功能的状态、动作、前提和变量修改采集出来。"); process.exit(0); }
const KIND = { transition: "流转", guard: "前提", regression: "回归" };
const vars = (v) => Object.entries(v).map(([k, x]) => `${k}=${JSON.stringify(x)}`).join(", ");
for (const { id, plan } of plans) {
  if (!plan.ok) { console.error(`${id}：算不出测试清单（${plan.reason}）`); process.exitCode = 1; continue; }
  const list = every ? plan.cases : plan.cases.filter((c) => !c.done);
  console.log(`${plan.machine.name}（${id}）：${plan.total} 条流转里 ${plan.walked} 条已有测试走过；清单共 ${plan.cases.length} 条，还缺 ${plan.todo} 条${plan.exhausted ? "" : "（模型太大，没有穷尽，清单可能不全）"}`);
  for (const u of plan.unreachable) console.log(`  ! “${u.from}”上的“${u.event}”在模型里永远走不到，写不出测试：先确认是模型漏了前提，还是这条流转是死的`);
  for (const c of list) {
    console.log(`\n  [${KIND[c.kind]}${c.done ? " · 已有测试" : ""}] ${c.title}`);
    console.log(`    起点：${c.given.state}${Object.keys(c.given.vars).length ? `，${vars(c.given.vars)}` : ""}`);
    c.steps.forEach((s, i) => console.log(`    ${i + 1}. ${s.event}：${s.from} → ${s.to}${Object.keys(s.vars).length ? `  （${vars(s.vars)}）` : ""}`));
    if (c.reject) console.log(`    然后做“${c.reject.event}”：应当被拒绝，因为前提 ${c.reject.guard} 不成立`);
    else if (c.kind === "regression") console.log(`    走到这里时规则被违反：${c.breaks}。修好后，这条路径应当走不通，或走到这里时规则成立`);
    else console.log(`    期望：状态是 ${c.expect.state}${Object.keys(c.expect.vars).length ? `，${vars(c.expect.vars)}` : ""}`);
  }
  console.log("");
}
console.log("这些步骤来自图谱里的模型，不是真实代码。写成测试后，在片段里用 verifies 关系标明它走过哪些流转（attrs.transitions）、拒绝了哪条（attrs.rejects）、验证哪条规则（attrs.rules），清单里对应的条目就会划掉。");
