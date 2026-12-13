#!/usr/bin/env node
/*
 * The one command: collect (bronze) -> merge and validate (silver) -> build the page (gold),
 * then one screen of what matters. The other scripts are its steps and can still be run alone.
 *
 *   node atlas.cjs <repo> [--days 365] [--out <dir>] [--check]
 *
 * Reads <dir>/atlas.agent.json when it exists. --check exits with 1 when this run has violations the
 * previous run did not have, a guarantee got weaker, a conclusion lost the test or measurement behind it,
 * or a goal declared in the fragment is not met; so it can gate a commit.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const Atlas = require("../lib/core.cjs");

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const repoArg = args.find((a, i) => !a.startsWith("-") && !["--days", "--out"].includes(args[i - 1]));
if (!repoArg) { console.error("用法：node atlas.cjs <项目目录> [--days 365] [--out <输出目录>] [--check]"); process.exit(2); }
const repo = path.resolve(repoArg);
const dir = path.resolve(flag("--out", repo));
const file = (name) => path.join(dir, name);
const step = (script, list) => {
  try { return execFileSync(process.execPath, [path.join(__dirname, script), ...list], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }); }
  catch (_) { console.error(`\n${script} 没有完成，已停止。`); process.exit(1); }
};

fs.mkdirSync(dir, { recursive: true });
step("collect.cjs", [repo, "-o", file("atlas.collected.json"), "--days", flag("--days", "365")]);
const parts = [file("atlas.collected.json")];
const agent = file("atlas.agent.json");
const hasAgent = fs.existsSync(agent);
let named = false;
if (hasAgent) { try { named = !!(JSON.parse(fs.readFileSync(agent, "utf8")).meta || {}).project; } catch (_) { named = false; } }
if (!named) {
  // Without a fragment from the agent the project still needs a name; take the directory's.
  const defaults = path.join(os.tmpdir(), "atlas.defaults.json");
  fs.writeFileSync(defaults, JSON.stringify({ meta: { project: path.basename(repo) } }));
  parts.push(defaults);
}
if (hasAgent) parts.push(agent);
step("merge.cjs", [...parts, "-o", file("atlas.graph.json")]);
step("build.cjs", [file("atlas.graph.json"), "-o", file("atlas.html")]);

const graph = JSON.parse(fs.readFileSync(file("atlas.graph.json"), "utf8"));
const all = Atlas.claims(graph);
const home = Atlas.home(graph, null, all);
const n = home.numbers;
const MARK = { ok: "●", warn: "▲", bad: "✗", unknown: "○" };
console.log(`Atlas · ${graph.meta.project}`);
for (const t of Atlas.lineage(graph, all)) console.log(`  ${MARK[t.state]} ${t.name}：${t.lines[0]}${t.state === "warn" || t.state === "bad" ? `（${t.lines[t.lines.length - 1]}）` : ""}`);
console.log(`\n  规则  ${n.rules.refuted} 条有反例 · ${n.rules.proved} 条穷举通过 · ${n.rules.unchecked} 条未检查`);
console.log(`  范式  ${n.paradigms.refuted} 条违反 · ${n.paradigms.proved} 条对齐 · ${n.paradigms.unchecked} 条未检查`);
console.log(`  问题  ${n.issues.critical} 个严重 · ${n.issues.warn} 个警告 · ${n.issues.info} 个提示`);
const best = home.ledger.groups.flatMap((g) => g.items.slice(0, 2).map((c) => ({ ...c, group: g.name }))).slice(0, 5);
if (best.length) { console.log("\n  先做哪个最划算："); best.forEach((c, i) => console.log(`    ${i + 1}. [${c.group}] ${c.gain.text}（${c.status === "inferred" && c.gain.basis !== "estimated" ? "疑似" : Atlas.BASES[c.gain.basis]}）  ${c.title}`)); }
else if (home.start.length) { console.log("\n  最该先看："); home.start.forEach((c, i) => console.log(`    ${i + 1}. ${c.title}`)); }
if (home.ledger.suspects.length) console.log(`  另有 ${home.ledger.suspects.length} 处疑点没有数字（疑似 N+1、O(n²) 或造轮子），用 query.cjs --top 查看。`);
if (home.runnable.length) console.log(`\n  可以仿真：${home.runnable.map((m) => m.name).join("、")}`);
// Every concern is one stream through the three tiers; say where each one stops.
const flow = Atlas.streams(graph, all);
const CELL = { ok: "●", warn: "▲", empty: "○" };
console.log("\n  各条流走到了哪（铜 采集 · 银 图谱 · 金 结论）：");
for (const st of flow) console.log(`    ${st.name.padEnd(4, "　")} ${st.cells.map((c) => CELL[c.state]).join(" ")}  ${st.cells.map((c) => c.text).join(" → ")}`);
if (n.pinned && n.pinned.total) console.log(`\n  规则里有测试钉住的：${n.pinned.tested} / ${n.pinned.total}`);
const ch = home.change;
if (ch) {
  console.log(`\n  相比上一次：新增 ${ch.added.length} 处违反 · 修好 ${ch.fixed.length} 处${ch.weakened.length ? ` · ${ch.weakened.length} 条从通过变成未检查` : ""}`);
  ch.added.forEach((c) => console.log(`    + ${c.title}`));
  ch.weakened.forEach((c) => console.log(`    ? ${c.title}`));
  ch.fixed.forEach((c) => console.log(`    - ${c.title}`));
  (ch.downgraded || []).forEach((c) => console.log(`    ↓ ${c.title}：从“${c.from}”降到“${c.to}”`));
  (ch.totals || []).forEach((t) => console.log(`    ${t.name}的余量：${t.before} → ${t.after}${t.unit === "ms" ? " ms" : " 行"}`));
} else console.log("\n  这是第一次生成，没有可对比的上一次。");
if (!hasAgent) console.log(`\n  只有脚本数出来的部分。状态机、规则、范式等需要读懂代码的内容，写进 ${path.relative(process.cwd(), agent) || agent} 后重新运行。`);
console.log(`\n  页面：${file("atlas.html")}`);
console.log(`  提问：node ${path.relative(process.cwd(), path.join(__dirname, "query.cjs"))} ${file("atlas.graph.json")} <对象 id 或文件路径> [about|impact|rules|model|accept|tests|deps]`);
// Acceptance: what was open last time (or the declared goals), judged one by one.
const acc = graph.meta.previous ? Atlas.acceptance(graph.meta.previous, graph, all) : null;
if (acc) {
  const WORD = { met: "已达成", unmet: "未达成", undecided: "无法判定" };
  console.log(`\n  验收（${acc.declared ? "片段里声明的目标" : "上一次待处理的结论"}）：${acc.met} 条已达成 · ${acc.unmet} 条未达成 · ${acc.undecided} 条无法判定`);
  for (const x of acc.items.filter((i) => acc.declared || i.verdict !== "unmet").slice(0, 12)) console.log(`    [${WORD[x.verdict]}] ${x.title}：${x.reason}`);
  console.log(`  三条总闸：${acc.gates.added.length ? `新增 ${acc.gates.added.length} 处违反` : "没有新增违反"} · ${acc.gates.weakened.length ? `${acc.gates.weakened.length} 条保证变弱` : "没有保证变弱"} · ${acc.gates.downgraded.length ? `${acc.gates.downgraded.length} 条证据降级` : "没有证据降级"}`);
}
if (args.includes("--check") && acc && !acc.ok) { console.error(`\n--check：${acc.declared && acc.items.some((x) => x.verdict !== "met") ? "声明的目标没有全部达成" : "这次比上一次多了违反、少了保证或丢了证据"}，未通过。`); process.exit(1); }
