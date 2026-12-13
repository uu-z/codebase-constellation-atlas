/*
 * Atlas core: the fixed graph structure, its validator, the detectors that
 * derive findings from it, and the projections that turn it into diagrams.
 * Plain script with no dependencies: it is inlined into atlas.html and also
 * required by the Node scripts, so keep it free of browser and Node APIs.
 */
(function (root) {
  "use strict";

  const SCHEMA = "atlas.graph/4";
  const SCHEMAS = ["atlas.graph/1", "atlas.graph/2", "atlas.graph/3", SCHEMA];
  const ORDER = { critical: 0, warn: 1, info: 2 };
  /* Where a measure starts to count as a problem. A graph can override any of them in meta.thresholds. */
  const THRESHOLDS = { complexity: 15, depth: 5, functionLoc: 80, repeat: 5, slowShare: 0.3, serialShare: 0.2, fanIn: 8, godLoc: 300, chain: 6, shotgunModules: 3, duplicateLines: 8, listed: 12, thinUses: 2, scatterFiles: 8, scatterModules: 3 };
  const limits = (graph) => ({ ...THRESHOLDS, ...((graph.meta || {}).thresholds || {}) });
  const UNITS = { ms: "省时间", change: "降改动成本", lines: "可删代码", objects: "缩小波及面", unguarded: "没有保护的高风险地带", reuse: "可以交给现成库的代码" };
  const BASES = { measured: "实测", computed: "由代码算出", estimated: "估计" };
  const fmtTime = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)}s` : `${Math.round(ms)}ms`);

  /* ---------- helpers ---------- */
  const textWidth = (s) =>
    [...String(s || "")].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 12.5 : 7.3), 0);
  const by = (key) => (a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
  const uniq = (list) => [...new Set(list)];
  const pairId = (a, b) => `pair:${a}|${b}`;

  function index(graph) {
    const ix = {
      ent: new Map(), rel: new Map(), step: new Map(), table: new Map(), rule: new Map(),
      layer: new Map(), children: new Map(), out: new Map(), inc: new Map(),
    };
    for (const l of graph.layers || []) ix.layer.set(l.id, l);
    for (const e of graph.entities || []) {
      ix.ent.set(e.id, e);
      if (e.parent) {
        if (!ix.children.has(e.parent)) ix.children.set(e.parent, []);
        ix.children.get(e.parent).push(e);
      }
    }
    for (const r of graph.relations || []) {
      ix.rel.set(r.id, r);
      if (!ix.out.has(r.from)) ix.out.set(r.from, []);
      if (!ix.inc.has(r.to)) ix.inc.set(r.to, []);
      ix.out.get(r.from).push(r);
      ix.inc.get(r.to).push(r);
    }
    for (const t of graph.traces || []) for (const s of t.steps || []) ix.step.set(s.id, s);
    for (const t of graph.tables || []) {
      ix.table.set(t.id, t);
      for (const r of t.rules || []) ix.rule.set(r.id, r);
    }
    return ix;
  }
  const kids = (ix, id, kind) => (ix.children.get(id) || []).filter((e) => !kind || e.kind === kind);
  const ofKind = (graph, kinds) => (graph.entities || []).filter((e) => kinds.includes(e.kind));
  const relsOf = (graph, kinds) => (graph.relations || []).filter((r) => kinds.includes(r.kind));
  const srcText = (s) => (s && s.file ? (s.line ? `${s.file}:${s.line}` : s.file) : "");

  /* ---------- validation ---------- */
  function validate(graph) {
    const errors = [];
    const warnings = [];
    if (!graph || typeof graph !== "object" || Array.isArray(graph)) return { errors: ["图谱必须是对象"], warnings };
    for (const key of ["layers", "entities", "relations", "traces", "tables", "invariants", "paradigms", "scenarios", "goals", "findings"]) {
      if (graph[key] !== undefined && (!Array.isArray(graph[key]) || graph[key].some((x) => !x || typeof x !== "object" || Array.isArray(x)))) return { errors: [`${key} 必须是对象数组`], warnings };
    }
    const err = (m) => errors.push(m);
    if (!graph || typeof graph !== "object") return { errors: ["图谱不是一个对象"], warnings };
    if (!graph.meta || !SCHEMAS.includes(graph.meta.schema)) err(`meta.schema 必须是 "${SCHEMA}"（仍接受旧版 ${SCHEMAS.slice(0, -1).join("、")}）`);
    if (!graph.meta || !graph.meta.project) err("meta.project 缺失");
    const seen = new Set();
    const claim = (id, what) => {
      if (typeof id !== "string" || !id) return err(`${what} 缺少 id`);
      if (seen.has(id)) err(`id 重复：${id}`);
      seen.add(id);
    };
    const needSource = (x, what) => {
      if (!x.source || typeof x.source.file !== "string" || !x.source.file) err(`${what} 缺少出处 source.file`);
      if (x.origin !== "observed" && x.origin !== "inferred") err(`${what} 的 origin 必须是 observed 或 inferred`);
    };
    const layers = new Set((graph.layers || []).map((l) => l.id));
    for (const l of graph.layers || []) {
      if (!l.id || !l.name || !l.scheme || typeof l.order !== "number") err(`分层 ${l.id || "?"} 需要 id、name、scheme、order`);
      for (const a of l.allow || []) if (!layers.has(a)) err(`分层 ${l.id} 的 allow 指向不存在的分层 ${a}`);
    }
    const ents = new Set((graph.entities || []).map((e) => e.id));
    for (const e of graph.entities || []) {
      claim(e.id, "实体");
      if (!e.kind || !e.name) err(`实体 ${e.id} 需要 kind 和 name`);
      if (e.parent && !ents.has(e.parent)) err(`实体 ${e.id} 的 parent 不存在：${e.parent}`);
      if (e.layer && !layers.has(e.layer)) err(`实体 ${e.id} 的 layer 不存在：${e.layer}`);
      needSource(e, `实体 ${e.id}`);
    }
    for (const r of graph.relations || []) {
      claim(r.id, "关系");
      if (!r.kind) err(`关系 ${r.id} 需要 kind`);
      if (!ents.has(r.from)) err(`关系 ${r.id} 的 from 不存在：${r.from}`);
      if (!ents.has(r.to)) err(`关系 ${r.id} 的 to 不存在：${r.to}`);
      needSource(r, `关系 ${r.id}`);
    }
    for (const t of graph.traces || []) {
      claim(t.id, "轨迹");
      if (typeof t.measured !== "boolean") err(`轨迹 ${t.id} 必须写明 measured 是 true（实测）还是 false（估计）`);
      if (!["interaction", "request", "profile"].includes(t.kind)) err(`轨迹 ${t.id} 的 kind 必须是 interaction、request 或 profile`);
      needSource(t, `轨迹 ${t.id}`);
      const ids = new Set((t.steps || []).map((s) => s.id));
      for (const s of t.steps || []) {
        claim(s.id, "轨迹步骤");
        if (s.parent && !ids.has(s.parent)) err(`步骤 ${s.id} 的 parent 不存在：${s.parent}`);
        if (s.at !== undefined && !ents.has(s.at)) err(`步骤 ${s.id} 的 at 必须是已有实体（这一步在哪个对象里执行）：${s.at}`);
        if (t.kind === "interaction") {
          if (!ents.has(s.from) || !ents.has(s.to)) err(`步骤 ${s.id} 的 from/to 必须是已有实体`);
        } else if (typeof s.start !== "number" || typeof s.dur !== "number") {
          err(`步骤 ${s.id} 需要数值型的 start 和 dur`);
        }
      }
    }
    for (const t of graph.tables || []) {
      claim(t.id, "规则表");
      needSource(t, `规则表 ${t.id}`);
      const conds = new Set((t.conditions || []).map((c) => c.id));
      for (const c of t.conditions || []) if (!Array.isArray(c.values) || c.values.length < 2) err(`规则表 ${t.id} 的条件 ${c.id} 需要至少两个取值`);
      for (const r of t.rules || []) {
        claim(r.id, "规则");
        for (const k of Object.keys(r.when || {})) if (!conds.has(k)) err(`规则 ${r.id} 用了未声明的条件 ${k}`);
        if (r.then === undefined) err(`规则 ${r.id} 缺少 then`);
      }
    }
    const tryExpr = (text, what) => { try { parseExpr(text); } catch (e) { err(`${what}：${e.message}`); } };
    for (const e of graph.entities || []) {
      if (e.kind !== "machine" || !(e.attrs || {}).vars) continue;
      if (!Array.isArray(e.attrs.vars)) { err(`状态机 ${e.id} 的 attrs.vars 必须是数组`); continue; }
      for (const v of e.attrs.vars) {
        if (!v || !/^[A-Za-z_]\w*$/.test(v.name || "") || v.name === "state") err(`状态机 ${e.id} 的变量名必须是英文标识符，且不能叫 state：${v && v.name}`);
        else if (!Array.isArray(v.values) || !v.values.length) err(`状态机 ${e.id} 的变量 ${v.name} 需要列出有限的取值 values`);
        else if (!v.values.includes(v.init)) err(`状态机 ${e.id} 的变量 ${v.name} 的初值 init 不在取值范围里`);
      }
    }
    for (const r of graph.relations || []) {
      const attrs = r.attrs || {};
      if (r.kind !== "transition") continue;
      if (attrs.guard !== undefined) tryExpr(attrs.guard, `流转 ${r.id} 的 guard`);
      for (const v of Object.values(attrs.effect || {})) if (typeof v === "string") tryExpr(v, `流转 ${r.id} 的 effect`);
    }
    for (const v of graph.invariants || []) {
      claim(v.id, "规则");
      if (!v.name) err(`规则 ${v.id} 需要 name`);
      if (!["safety", "deadlock", "liveness"].includes(v.kind)) err(`规则 ${v.id} 的 kind 必须是 safety、deadlock 或 liveness`);
      if (!ents.has(v.scope)) err(`规则 ${v.id} 的 scope 不存在：${v.scope}`);
      if (v.expr !== undefined && v.expr !== "") tryExpr(v.expr, `规则 ${v.id} 的 expr`);
      needSource(v, `规则 ${v.id}`);
    }
    const invIds = new Set((graph.invariants || []).map((v) => v.id));
    const transIds = new Set((graph.relations || []).filter((r) => r.kind === "transition").map((r) => r.id));
    for (const sc of graph.scenarios || []) {
      claim(sc.id, "验收场景");
      if (!sc.name) err(`验收场景 ${sc.id} 需要 name`);
      if (!ents.has(sc.machine)) err(`验收场景 ${sc.id} 的 machine 不存在：${sc.machine}`);
      if (!Array.isArray(sc.steps) || !sc.steps.every((x) => typeof x === "string")) err(`验收场景 ${sc.id} 的 steps 必须是动作名称的数组`);
      if (typeof sc.expect !== "string" || !sc.expect) err(`验收场景 ${sc.id} 需要 expect（走完后应当成立的条件）`);
      else tryExpr(sc.expect, `验收场景 ${sc.id} 的 expect`);
      needSource(sc, `验收场景 ${sc.id}`);
    }
    const scIds = new Set((graph.scenarios || []).map((x) => x.id));
    for (const r of graph.relations || []) {
      if (r.kind !== "verifies") continue;
      const a = r.attrs || {};
      for (const x of a.rules || []) if (!invIds.has(x)) err(`关系 ${r.id} 说它验证规则 ${x}，但图谱里没有这条规则`);
      for (const x of [...(a.transitions || []), ...(a.rejects || [])]) if (!transIds.has(x)) err(`关系 ${r.id} 说它走过流转 ${x}，但图谱里没有这条流转`);
      for (const x of a.scenarios || []) if (!scIds.has(x)) err(`关系 ${r.id} 说它对应验收场景 ${x}，但图谱里没有这个场景`);
    }
    for (const e of graph.entities || []) {
      const c = (e.metrics || {}).coverage;
      if (c === undefined) continue;
      // A coverage figure is only as good as the report it was read from.
      if (typeof c !== "number" || c < 0 || c > 1) err(`${e.id} 的 metrics.coverage 必须是 0 到 1 之间的数`);
      else if (!(e.attrs || {}).coverageFrom) err(`${e.id} 写了覆盖率，就必须用 attrs.coverageFrom 写明读自哪份报告`);
    }
    for (const g of graph.goals || []) {
      claim(g.id, "目标");
      if (typeof g.claim !== "string" || !g.claim) err(`目标 ${g.id} 需要 claim（要解决的那条结论的 id）`);
    }
    for (const p of graph.paradigms || []) {
      claim(p.id, "范式");
      const def = PARADIGMS[p.paradigm];
      if (!def) { err(`范式 ${p.id} 的 paradigm 必须是 ${Object.keys(PARADIGMS).join("、")} 之一`); continue; }
      needSource(p, `范式 ${p.id}`);
      if (p.roles && typeof p.roles === "object" && !Array.isArray(p.roles)) {
        for (const [role, ids] of Object.entries(p.roles)) {
          if (def.roles && !def.roles.some((r) => r.id === role)) err(`范式 ${p.id} 的角色 ${role} 不属于${def.name}（可用：${def.roles.map((r) => r.id).join("、")}）`);
          if (!Array.isArray(ids)) err(`范式 ${p.id} 的角色 ${role} 必须是实体 id 的数组`);
          else for (const id of ids) if (!ents.has(id)) err(`范式 ${p.id} 的角色 ${role} 指向不存在的实体 ${id}`);
        }
      } else if (p.scheme) {
        if (!(graph.layers || []).some((l) => l.scheme === p.scheme)) err(`范式 ${p.id} 的 scheme 没有对应的分层：${p.scheme}`);
      } else err(`范式 ${p.id} 需要 roles（角色 → 实体 id）或 scheme（一套分层的名称）`);
    }
    for (const t of graph.tables || []) for (const g of tableGaps(t)) seen.add(g.id);
    const targetOk = (t) => {
      if (seen.has(t)) return true;
      const m = /^pair:(.+)\|(.+)$/.exec(t);
      return !!m && ents.has(m[1]) && ents.has(m[2]);
    };
    for (const f of graph.findings || []) {
      claim(f.id, "发现");
      if (!(f.severity in ORDER)) err(`发现 ${f.id} 的 severity 必须是 critical、warn 或 info`);
      if (!f.title || !f.why || !f.fix) err(`发现 ${f.id} 需要 title、why、fix`);
      if (!Array.isArray(f.targets) || !f.targets.length) err(`发现 ${f.id} 至少要指向一个 target`);
      for (const t of f.targets || []) if (!targetOk(t)) err(`发现 ${f.id} 指向不存在的目标：${t}`);
      if (!Array.isArray(f.evidence) || !f.evidence.length || !f.evidence.every((e) => e && e.file)) err(`发现 ${f.id} 需要至少一条带 file 的 evidence`);
      if (f.origin !== "observed" && f.origin !== "inferred") err(`发现 ${f.id} 的 origin 必须是 observed 或 inferred`);
      if (f.gain !== undefined) {
        const g = f.gain || {};
        if (typeof g.value !== "number" || !(g.unit in UNITS)) err(`发现 ${f.id} 的 gain 需要数值 value 和 unit（${Object.keys(UNITS).join("、")}）`);
        if (!(g.basis in BASES)) err(`发现 ${f.id} 的 gain.basis 必须写明数字的来历：${Object.keys(BASES).join("、")}`);
        // "Measured" is only true of a number read off a trace that was itself measured.
        else if (g.basis === "measured" && !(graph.traces || []).some((t) => t.id === g.trace && t.measured === true)) err(`发现 ${f.id} 的 gain 标为 measured，就必须用 gain.trace 指向一条 measured 为 true 的轨迹`);
      }
    }
    if (!errors.length) {
      for (const f of mergeFindings(graph)) if (f.unconfirmed) warnings.push(`发现 ${f.id} 声称来自检测器 ${f.detector}，但检测器没有在图谱里算出它`);
      for (const x of runScenarios(graph)) if (x.status === "unchecked") warnings.push(`验收场景 ${x.id} 未检查：${x.reason}`);
      for (const c of checkInvariants(graph)) if (c.status === "unchecked") warnings.push(`规则 ${c.id} 未检查：${c.reason}`);
      for (const a of alignment(graph)) for (const r of a.rules) if (r.status === "unchecked") warnings.push(`${a.name}的“${r.name}”未检查：${r.reason}`);
      for (const c of graph.meta.conflicts || []) warnings.push(`合并时 ${c.from} 想改写脚本实测的 ${c.id} 的 ${c.field}（${JSON.stringify(c.kept)} → ${JSON.stringify(c.rejected)}），已保留实测值`);
    }
    return { errors, warnings };
  }

  /* ---------- detectors ---------- */
  function sccs(nodeIds, edges) {
    const adj = new Map(nodeIds.map((id) => [id, []]));
    for (const e of edges) if (adj.has(e.from) && adj.has(e.to)) adj.get(e.from).push(e.to);
    let n = 0;
    const idx = new Map(), low = new Map(), stack = [], on = new Set(), out = [];
    const visit = (v) => {
      idx.set(v, n); low.set(v, n); n++;
      stack.push(v); on.add(v);
      for (const w of adj.get(v)) {
        if (!idx.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
        else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
      }
      if (low.get(v) === idx.get(v)) {
        const comp = [];
        let w;
        do { w = stack.pop(); on.delete(w); comp.push(w); } while (w !== v);
        if (comp.length > 1) out.push(comp);
      }
    };
    for (const id of nodeIds) if (!idx.has(id)) visit(id);
    return out;
  }

  const DEP_KINDS = ["module", "class", "service", "file"];

  function runDetectors(graph) {
    const ix = index(graph);
    const found = [];
    const names = (ids) => ids.map((id) => (ix.ent.get(id) || {}).name || id);
    const add = (detector, severity, category, targets, title, why, fix, extra) => {
      const evidence = [...((extra || {}).evidence || [])];
      for (const t of targets) {
        const x = ix.rel.get(t) || ix.ent.get(t) || ix.step.get(t) || ix.rule.get(t) || ix.table.get(t);
        if (x && x.source && x.source.file && evidence.length < 3 && !evidence.some((e) => e.file === x.source.file && e.line === x.source.line)) evidence.push(x.source);
      }
      const more = { ...(extra || {}) };
      delete more.evidence;
      // A suspicion is read off how the code is written; it is not a fact until someone or some trace confirms it.
      found.push({ id: `auto:${detector}:${targets[0]}`, detector, severity, category, title, why, fix, targets, evidence, origin: more.suspect ? "inferred" : "observed", auto: true, ...more });
    };
    const repeats = [];
    const deps = relsOf(graph, ["depends"]);

    // Dependency cycles, per entity kind.
    for (const kind of DEP_KINDS) {
      const ids = ofKind(graph, [kind]).map((e) => e.id);
      const set = new Set(ids);
      // Type-only imports vanish at build time, so they cannot form a real cycle.
      const edges = deps.filter((r) => set.has(r.from) && set.has(r.to) && !(r.attrs || {}).typeOnly);
      for (const comp of sccs(ids, edges)) {
        const inComp = new Set(comp);
        const loop = edges.filter((r) => inComp.has(r.from) && inComp.has(r.to)).map((r) => r.id);
        add("cycle", "critical", "结构", [...loop, ...comp], `${names(comp).join("、")} 形成循环依赖`,
          `这 ${comp.length} 个部分互相依赖成环，无法单独测试、单独发布，改任何一个都可能带坏其他。`,
          "找出环上最弱的一条依赖，改成事件、回调或把共用部分抽到下层。");
      }
    }

    // Layer rules: a dependency must stay inside the layer or go to an allowed one.
    for (const r of deps) {
      const a = ix.ent.get(r.from), b = ix.ent.get(r.to);
      const la = a && ix.layer.get(a.layer), lb = b && ix.layer.get(b.layer);
      if (!la || !lb || la.id === lb.id || la.scheme !== lb.scheme || !Array.isArray(la.allow)) continue;
      if (la.allow.includes(lb.id)) continue;
      add("layer", "critical", "结构", [r.id, a.id], `${a.name}（${la.name}）不应依赖 ${b.name}（${lb.name}）`,
        `分层规则只允许“${la.name}”依赖 ${la.allow.length ? la.allow.map((id) => `“${ix.layer.get(id).name}”`).join("、") : "同层"}，这条依赖越过了规则。`,
        `让 ${a.name} 通过允许的那一层间接使用 ${b.name}，或把需要的能力作为参数传入。`);
    }

    // Hubs and islands.
    for (const kind of ["module", "table"]) {
      const group = ofKind(graph, [kind]);
      const set = new Set(group.map((e) => e.id));
      const linkKinds = kind === "table" ? ["references"] : ["depends"];
      const tableOf = (id) => { const e = ix.ent.get(id); return e && e.kind === "column" ? e.parent : id; };
      const links = relsOf(graph, linkKinds).map((r) => ({ id: r.id, from: tableOf(r.from), to: tableOf(r.to) })).filter((r) => set.has(r.from) && set.has(r.to));
      if (links.length < 2) continue;
      for (const e of group) {
        const incoming = links.filter((r) => r.to === e.id && r.from !== e.id);
        const fanIn = uniq(incoming.map((r) => r.from).filter((id) => !((ix.ent.get(id) || {}).attrs || {}).auxiliary)).length;
        if (kind === "module" && fanIn >= Math.max(5, Math.ceil(group.filter((x) => !(x.attrs || {}).auxiliary).length * 0.4))) {
          add("hub", "warn", "结构", [e.id, ...incoming.map((r) => r.id)], `${e.name} 被 ${fanIn} 个模块依赖`,
            `${group.length} 个模块里有 ${fanIn} 个依赖它。改它等于改全局，每次都要全量回归。`,
            "按职责拆成几个小模块，让各处只依赖自己用到的那一部分。", { gain: { value: fanIn, unit: "objects", basis: "computed", text: `牵连 ${fanIn} 个模块` } });
        }
        if (!(e.attrs || {}).auxiliary && !links.some((r) => r.from === e.id || r.to === e.id)) {
          add("island", "info", kind === "table" ? "数据" : "结构", [e.id], `${e.name} 与其他${kind === "table" ? "表" : "模块"}没有任何关联`,
            "孤立的部分通常是忘了删的旧东西，仍占用构建或存储，还可能带着过期依赖。", "确认没有外部入口后删除或归档。");
        }
      }
    }

    // State machines.
    for (const m of ofKind(graph, ["machine"])) {
      const states = kids(ix, m.id, "state");
      const events = kids(ix, m.id, "event");
      const sid = new Set(states.map((s) => s.id));
      const trans = relsOf(graph, ["transition"]).filter((r) => sid.has(r.from) && sid.has(r.to));
      const ignores = new Set(relsOf(graph, ["ignores"]).map((r) => `${r.from}|${r.to}`));
      for (const s of states) {
        const attrs = s.attrs || {};
        const outs = trans.filter((r) => r.from === s.id && r.to !== s.id);
        const ins = trans.filter((r) => r.to === s.id && r.from !== s.id);
        if (ins.length && !outs.length && !attrs.final) {
          add("dead-state", "critical", "行为", [s.id, ...ins.map((r) => r.id)], `“${s.name}”进得去出不来`,
            `${m.name}里这个状态只有进入的流转、没有离开的流转，也没有标记为终态。对象一旦进入就永远卡住。`, "补上离开这个状态的流转，或明确把它标记为终态。");
        }
        if (!ins.length && !attrs.initial) {
          add("unreachable-state", "warn", "行为", [s.id, ...outs.map((r) => r.id)], `“${s.name}”永远到不了`,
            `没有任何流转指向它，它也不是初始状态。定义了却没有任何地方会进入。`, "补上进入它的流转；如果用不到，就删除这个状态。");
        }
        if (events.length) {
          const gaps = events.filter((ev) => !trans.some((r) => r.from === s.id && (r.attrs || {}).event === ev.id) && !ignores.has(`${s.id}|${ev.id}`));
          if (gaps.length) {
            add("state-gap", gaps.length === events.length ? "critical" : "warn", "行为", gaps.map((ev) => pairId(s.id, ev.id)),
              gaps.length === events.length ? `“${s.name}”对所有事件都没有定义` : `“${s.name}”遇到${gaps.map((g) => `“${g.name}”`).join("、")}时没有定义`,
              "既没有写流转，也没有明确写“忽略”。实际行为取决于代码碰巧怎么写，重复回调或迟到的事件会造成不一致。",
              "为每个空格写明去向，或明确标记为忽略。");
          }
        }
      }
    }

    // Rule tables: conflicts, duplicates, uncovered combinations.
    for (const t of graph.tables || []) {
      const conds = t.conditions || [];
      const rules = t.rules || [];
      const overlap = (a, b) => conds.every((c) => a.when[c.id] === undefined || b.when[c.id] === undefined || a.when[c.id] === b.when[c.id]);
      const same = (a, b) => conds.every((c) => a.when[c.id] === b.when[c.id]);
      for (let i = 0; i < rules.length; i++) {
        for (let j = i + 1; j < rules.length; j++) {
          const a = rules[i], b = rules[j];
          if (same(a, b) && a.then === b.then) {
            add("rule-duplicate", "info", "行为", [b.id, a.id], `${b.name || b.id} 与 ${a.name || a.id} 完全相同`, "两条规则的条件和结果一模一样，以后修改时容易只改其中一条。", `删除 ${b.name || b.id}。`);
          } else if (overlap(a, b) && a.then !== b.then) {
            add("rule-conflict", "critical", "行为", [a.id, b.id], `${a.name || a.id} 与 ${b.name || b.id} 互相矛盾`,
              `存在同时满足两条规则的情况，但结果不同（${a.then} 对 ${b.then}）。实际结果取决于代码里谁写在前面。`, "给其中一条加上互斥条件，或明确优先级。");
          }
        }
      }
      const gaps = tableGaps(t);
      if (gaps.length) {
        add("rule-gap", "warn", "行为", gaps.map((g) => g.id), `${t.name}有 ${gaps.length} 种情况没有任何规则覆盖`,
          "这些条件组合落不进任何一条规则，结果取决于代码的默认值。", "为缺口补上规则，并让“无匹配”报错而不是静默返回默认值。");
      }
    }

    // Traces: repeated sibling calls and the single slowest step.
    for (const t of graph.traces || []) {
      if (t.kind === "interaction") continue;
      const steps = t.steps || [];
      const total = Math.max(...steps.filter((s) => !s.parent).map((s) => s.dur), 0);
      const norm = (s) => String(s.label).replace(/#?\d+/g, "").replace(/\s+/g, " ").trim();
      const groups = new Map();
      for (const s of steps) {
        if (!s.parent) continue;
        const key = `${s.parent}|${norm(s)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(s);
      }
      const repeated = new Set();
      const inMs = (t.unit || "ms") === "ms";
      const basis = t.measured ? "measured" : "estimated";
      const share = (v) => (total ? Math.round((v / total) * 100) : 0);
      for (const [key, list] of groups) {
        if (list.length < limits(graph).repeat) continue;
        list.forEach((s) => repeated.add(s.id));
        const sum = list.reduce((a, s) => a + s.dur, 0);
        const parent = key.split("|")[0];
        add("repeated-call", "critical", "性能", [parent, ...list.map((s) => s.id)], `同一个调用重复了 ${list.length} 次，共 ${sum} ${t.unit || "ms"}`,
          `“${norm(list[0])}”在同一个父步骤里逐个执行了 ${list.length} 次，占整条轨迹的 ${total ? Math.round((sum / total) * 100) : 0}%。数量越多越慢。`, "改成一次批量调用。",
          inMs ? { gain: { value: sum - Math.max(...list.map((s) => s.dur)), unit: "ms", basis, trace: t.id, text: `约省 ${fmtTime(sum - Math.max(...list.map((s) => s.dur)))}（占这条请求 ${share(sum - Math.max(...list.map((s) => s.dur)))}%）` } } : {});
        repeats.push({ id: `auto:repeated-call:${parent}`, at: uniq([ix.step.get(parent), ...list].map((s) => s && s.at).filter(Boolean)) });
      }
      const hasChild = new Set(steps.map((s) => s.parent).filter(Boolean));
      const leaves = steps.filter((s) => !hasChild.has(s.id) && !repeated.has(s.id) && s.parent);
      const slow = leaves.sort((a, b) => b.dur - a.dur)[0];
      if (slow && total && slow.dur / total >= limits(graph).slowShare) {
        add("slow-step", "warn", "性能", [slow.id], `最慢的一段：${slow.label} 占 ${Math.round((slow.dur / total) * 100)}%`,
          `单独这一步就用掉了整条轨迹 ${Math.round((slow.dur / total) * 100)}% 的时间${t.measured ? "" : "（估计值）"}。`, "优先优化这一步：缓存、批量、异步化，或移出主路径。",
          inMs ? { gain: { value: slow.dur, unit: "ms", basis, trace: t.id, upper: true, text: `最多省 ${fmtTime(slow.dur)}（占 ${share(slow.dur)}%）` } } : {});
      }
      // Steps under one parent that run one after another: if they do not need each other's results they could run together.
      if (t.kind === "request" && inMs) {
        const byParent = new Map();
        for (const s of steps) if (s.parent && !repeated.has(s.id)) { if (!byParent.has(s.parent)) byParent.set(s.parent, []); byParent.get(s.parent).push(s); }
        for (const [parent, list] of byParent) {
          const row = [...list].sort((a, b) => a.start - b.start);
          const chain = row.filter((s, k) => !k || s.start >= row[k - 1].start + row[k - 1].dur);
          if (chain.length < 3 || chain.length !== row.length) continue;
          const sum = chain.reduce((a, s) => a + s.dur, 0), save = sum - Math.max(...chain.map((s) => s.dur));
          if (!total || save / total < limits(graph).serialShare) continue;
          add("serial-calls", "info", "性能", [parent, ...chain.map((s) => s.id)], `${(ix.step.get(parent) || {}).label || parent} 下 ${chain.length} 步首尾相接，共 ${fmtTime(sum)}`,
            `这 ${chain.length} 步一步做完才做下一步。轨迹看不出它们是否用到彼此的结果；如果互不依赖，同时发起只需要最慢那一步的时间。`, "确认哪几步互不依赖，把它们并行发起。",
            { suspect: true, gain: { value: save, unit: "ms", basis: "estimated", trace: t.id, upper: true, text: `全部并行最多省 ${fmtTime(save)}（占 ${share(save)}%）` } });
        }
      }
    }

    // Foreign keys without an index.
    for (const r of relsOf(graph, ["references"])) {
      const col = ix.ent.get(r.from);
      if (!col || col.kind !== "column") continue;
      const attrs = col.attrs || {};
      if (attrs.indexed || attrs.pk) continue;
      const table = ix.ent.get(col.parent);
      add("fk-no-index", "critical", "数据", [r.id, col.parent, col.id], `${table ? table.name : "?"}.${col.name} 是外键但没有索引`,
        "按这一列关联或筛选时只能整表扫描，数据量一大就慢。", `在 ${table ? table.name : "?"}(${col.name}) 上建索引。`);
    }

    // Change hotspots: complex and frequently changed.
    const files = ofKind(graph, ["file"]).filter((f) => f.metrics && f.metrics.churn > 0 && f.metrics.complexity > 0 && !(f.attrs || {}).test);
    if (files.length >= 5) {
      const maxChurn = Math.max(...files.map((f) => f.metrics.churn));
      const maxCx = Math.max(...files.map((f) => f.metrics.complexity));
      for (const f of files) {
        if (f.metrics.churn / maxChurn >= 0.6 && f.metrics.complexity / maxCx >= 0.6) {
          add("hotspot", "critical", "演进", [f.id], `${f.name}：又复杂又常改`,
            `改动次数 ${f.metrics.churn}、复杂度 ${f.metrics.complexity}，两项都排在全项目前列。每次改动都在高风险地带施工。`, "先为主流程补测试，再按职责拆分。",
            { gain: { value: f.metrics.complexity * f.metrics.churn, unit: "change", basis: "computed", text: `复杂度 ${f.metrics.complexity} × 改动 ${f.metrics.churn} 次` }, effort: { files: 1, lines: f.metrics.loc || 0 } });
        }
      }
    }

    // Files that keep changing together although neither imports the other.
    relsOf(graph, ["cochange"]).filter((r) => (r.attrs || {}).imports === false && (r.attrs || {}).count >= 10)
      .sort((a, b) => b.attrs.count - a.attrs.count).slice(0, 5).forEach((r) => {
        add("hidden-coupling", "info", "演进", [r.id, r.from, r.to], `${names([r.from])[0]} 和 ${names([r.to])[0]} 一起改了 ${r.attrs.count} 次，却互不引用`,
          "两个文件之间没有任何引用关系，却总是出现在同一次提交里。说明存在代码里看不出来的约定，改一个时容易忘记另一个。", "找出它们共同遵守的约定，抽成一处共用的定义；如果只是批量整理造成的，可以忽略。");
      });

    // Routes: weaker protection than the parent, and pages nothing links to.
    const routes = ofKind(graph, ["route"]);
    const nav = relsOf(graph, ["navigates"]);
    for (const r of routes) {
      const guard = (r.attrs || {}).guard || null;
      let p = r.parent && ix.ent.get(r.parent);
      while (p && !((p.attrs || {}).guard)) p = p.parent && ix.ent.get(p.parent);
      const pg = p ? p.attrs.guard : null;
      if (pg && guard !== pg) {
        add("route-guard", guard ? "warn" : "critical", "界面", [r.id], guard ? `${r.name} 的访问保护与上级不一致` : `${r.name} 没有访问保护，但它的上级有`,
          `上级页面 ${p.name} 要求“${pg}”，这一页${guard ? `只要求“${guard}”` : "什么都不检查"}。知道网址就能绕过上级的保护。`, "把访问检查放到上级统一处理，子页面不再各写各的。");
      }
      if (nav.length && r.parent && !nav.some((n) => n.to === r.id)) {
        add("route-orphan", "info", "界面", [r.id], `${r.name} 没有任何入口`, "没有页面链接到它，用户只能靠输入网址到达。通常是忘了下线的旧页面。", "确认不再需要后删除，并把旧网址跳转走。");
      }
    }

    // Single points of failure.
    const services = ofKind(graph, ["service"]);
    if (services.length >= 3) {
      const set = new Set(services.map((s) => s.id));
      const sdeps = deps.filter((r) => set.has(r.from) && set.has(r.to));
      for (const s of services) {
        if ((s.attrs || {}).replicas !== 1) continue;
        const hit = dependents(s.id, sdeps);
        if (hit.size / (services.length - 1) >= 0.5) {
          add("spof", "critical", "可靠性", [s.id, ...sdeps.filter((r) => r.to === s.id).map((r) => r.id)], `${s.name} 挂掉会带倒 ${services.length} 个服务中的 ${hit.size} 个`,
            "它只有一个实例、没有副本，却被大多数服务直接或间接依赖。", "增加副本和自动切换，并让依赖方在它不可用时有退路。", { gain: { value: hit.size, unit: "objects", basis: "computed", text: `带倒 ${hit.size} 个服务` } });
        }
      }
    }

    /* ---- what can be put a number on: complexity, repeated work, duplicated and dead code, spread of a change ---- */
    const T = limits(graph);
    const fileOf = (e) => { for (let x = e, n = 0; x && n < 20; x = ix.ent.get(x.parent), n++) if (x.kind === "file") return x; return null; };
    const churnOf = (e) => { const f = fileOf(e); return f && f.metrics && f.metrics.churn > 0 ? f.metrics.churn : 0; };
    // Tests, examples and tooling are not where the product's cost lies.
    const isTestCode = (e) => { const f = fileOf(e); return !!(f && ((f.attrs || {}).test || ((ix.ent.get(f.parent) || {}).attrs || {}).auxiliary)); };
    const withCode = graph.entities.filter((e) => (e.kind === "function" || e.kind === "file") && !isTestCode(e));
    const lines = (list) => list.map((s) => s.line).sort((a, b) => a - b).join("、");
    const spots = (e, list) => list.slice(0, 4).map((s) => ({ file: e.source.file, line: s.line }));

    // Functions too big to hold in one's head, weighted by how often their file changes.
    const heavy = ofKind(graph, ["function"]).filter((e) => e.metrics && !isTestCode(e) && (e.metrics.complexity >= T.complexity || e.metrics.depth >= T.depth || e.metrics.loc >= T.functionLoc))
      .map((e) => ({ e, churn: churnOf(e) })).sort((a, b) => b.e.metrics.complexity * Math.max(1, b.churn) - a.e.metrics.complexity * Math.max(1, a.churn)).slice(0, T.listed);
    for (const { e, churn } of heavy) {
      const m = e.metrics;
      const over = [m.complexity >= T.complexity ? `复杂度 ${m.complexity}（阈值 ${T.complexity}）` : "", m.depth >= T.depth ? `嵌套 ${m.depth} 层（阈值 ${T.depth}）` : "", m.loc >= T.functionLoc ? `${m.loc} 行（阈值 ${T.functionLoc}）` : ""].filter(Boolean);
      add("complex-function", m.complexity >= T.complexity * 2 && churn ? "warn" : "info", "复杂度", [e.id], `${e.name} 太复杂：${over.join("、")}`,
        `${over.join("，")}。${churn ? `它所在的文件近期改了 ${churn} 次，每次改动都要先读懂它。` : "没有它所在文件的改动记录，不知道它多常被改。"}`,
        "按分支拆成几个各做一件事的小函数，先为现有行为补测试。",
        { gain: { value: m.complexity * Math.max(1, churn), unit: "change", basis: "computed", text: churn ? `复杂度 ${m.complexity} × 改动 ${churn} 次` : `复杂度 ${m.complexity}` }, effort: { files: 1, lines: m.loc } });
    }

    // Loops that query or wait once per item. A trace that shows the repetition makes it measured; without one it stays a suspicion.
    const scopes = new Map();
    const holds = (holder, id) => { if (!scopes.has(holder)) scopes.set(holder, objectScope(graph, holder)); return scopes.get(holder).has(id); };
    for (const e of withCode) {
      const list = ((e.attrs || {}).suspects || []).filter((s) => s.kind === "loop-query" || s.kind === "loop-await");
      if (!list.length) continue;
      const seenIn = repeats.find((r) => r.at.some((x) => x === e.id || holds(x, e.id) || holds(e.id, x)));
      if (seenIn) {
        // The measured finding already says how much; this adds where in the code.
        const f = found.find((x) => x.id === seenIn.id);
        for (const s of spots(e, list)) if (!f.evidence.some((v) => v.file === s.file && v.line === s.line)) f.evidence.push(s);
        f.targets.push(e.id);
        f.fix = `改成一次批量调用。代码里对应的循环在 ${e.source.file}:${lines(list)}。`;
        f.effort = { files: 1, lines: (e.metrics || {}).loc || 0 };
        continue;
      }
      const query = list.some((s) => s.kind === "loop-query");
      add("n-plus-one", "warn", "性能", [e.id], `${e.name} 疑似 N+1：循环里逐个${query ? "查询" : "等待"}（${list.length} 处）`,
        `第 ${lines(list)} 行在循环里${query ? "发起查询或请求" : "逐个 await"}，循环多少次就调用多少次。这是按代码写法找到的疑点，没有实测耗时。`,
        "改成一次批量查询（IN、join 或批量接口），或确认循环次数恒定且很小。采集一条经过这里的请求轨迹，就能得到实际耗时。",
        { suspect: true, evidence: spots(e, list), effort: { files: 1, lines: (e.metrics || {}).loc || 0 } });
    }

    // Loops inside loops, and scans or sorts inside loops: possibly quadratic, never proven here.
    const WORD = { "nested-loop": "循环套循环", "loop-linear-scan": "循环里做线性查找", "loop-sort": "循环里排序" };
    const quad = withCode.map((e) => ({ e, list: ((e.attrs || {}).suspects || []).filter((s) => WORD[s.kind]) })).filter((x) => x.list.length)
      .sort((a, b) => b.list.length * Math.max(1, churnOf(b.e)) - a.list.length * Math.max(1, churnOf(a.e))).slice(0, T.listed);
    for (const { e, list } of quad) {
      const kinds = uniq(list.map((s) => s.kind));
      add("quadratic", list.some((s) => s.kind === "loop-sort") || list.length >= 3 ? "warn" : "info", "性能", [e.id], `${e.name} 疑似 O(n²)：${kinds.map((k) => WORD[k]).join("、")}（${list.length} 处）`,
        `${kinds.map((k) => `${WORD[k]}在第 ${lines(list.filter((s) => s.kind === k))} 行`).join("；")}。数据量小的时候没事，量一大耗时按平方增长。这是按代码写法找到的疑点，是否真的慢取决于数据规模。`,
        "先确认这些集合最多有多大；会变大的，把内层查找换成 Map / Set 查表，把排序提到循环外。",
        { suspect: true, evidence: spots(e, list), effort: { files: 1, lines: (e.metrics || {}).loc || 0 } });
    }

    // The same code in two places.
    for (const r of relsOf(graph, ["duplicates"])) {
      const n = (r.attrs || {}).lines || 0;
      if (n < T.duplicateLines) continue;
      const a = ix.ent.get(r.from), b = ix.ent.get(r.to);
      add("duplicate", n >= 30 ? "warn" : "info", "坏范式", [r.id, r.from, r.to], `${a.name} 和 ${b.name} 有 ${n} 行重复代码`,
        `两处的代码逐行相同（${a.source.file}:${r.attrs.fromLine} 与 ${b.source.file}:${r.attrs.toLine}）。改一处时另一处容易被忘掉。`, "抽成一个共用的函数，两处都调用它。",
        { gain: { value: n, unit: "lines", basis: "computed", text: `可合并 ${n} 行` }, effort: { files: a.id === b.id ? 1 : 2, lines: n }, evidence: [{ file: a.source.file, line: r.attrs.fromLine }, { file: b.source.file, line: r.attrs.toLine }] });
    }

    // Files nothing imports.
    for (const f of ofKind(graph, ["file"])) {
      if (!(f.attrs || {}).unreferenced) continue;
      const n = (f.metrics || {}).loc || 0;
      add("dead-file", "info", "坏范式", [f.id], `${f.name} 疑似没人用`, "没有任何文件引用它，它也不像入口文件。可能是通过字符串或配置动态加载的，删之前确认一下。", "确认没有动态引用后删除。",
        { suspect: true, ...(n ? { gain: { value: n, unit: "lines", basis: "computed", text: `可删 ${n} 行` } } : {}), effort: { files: 1, lines: n } });
    }

    // A file whose changes keep dragging other modules along.
    const moduleOfFile = (id) => { const f = ix.ent.get(id); return f && f.parent; };
    const drag = new Map();
    for (const r of relsOf(graph, ["cochange"])) for (const [me, other] of [[r.from, r.to], [r.to, r.from]]) {
      if (!moduleOfFile(other) || moduleOfFile(other) === moduleOfFile(me)) continue;
      if (!drag.has(me)) drag.set(me, { mods: new Set(), rels: [] });
      drag.get(me).mods.add(moduleOfFile(other)); drag.get(me).rels.push(r.id);
    }
    [...drag].filter(([id, d]) => d.mods.size >= T.shotgunModules && ix.ent.has(id) && !isTestCode(ix.ent.get(id))).sort((a, b) => b[1].mods.size - a[1].mods.size).slice(0, 5).forEach(([id, d]) => {
      add("shotgun", "warn", "坏范式", [id, ...d.rels], `改 ${ix.ent.get(id).name} 时常要同时改 ${d.mods.size} 个别的模块`,
        `提交历史里它总是和 ${names([...d.mods]).join("、")} 里的文件一起改。一件事散在好几个模块里，漏改一处就出错。`, "把这些总是一起变的部分收拢到一处，或者抽出它们共同依赖的定义。",
        { gain: { value: d.mods.size, unit: "objects", basis: "computed", text: `每次牵动 ${d.mods.size} 个模块` } });
    });

    // Stable-dependencies principle: something many depend on should not depend on something that keeps changing.
    const mods = ofKind(graph, ["module"]).filter((m) => !(m.attrs || {}).auxiliary);
    const modSet = new Set(mods.map((m) => m.id));
    const modDeps = deps.filter((r) => modSet.has(r.from) && modSet.has(r.to) && r.from !== r.to && !(r.attrs || {}).typeOnly);
    const modChurn = new Map(mods.map((m) => [m.id, graph.entities.reduce((n, e) => n + (e.kind === "file" && e.parent === m.id && e.metrics && e.metrics.churn ? e.metrics.churn : 0), 0)]));
    if ([...modChurn.values()].some((n) => n > 0)) {
      const fanIn = (id) => modDeps.filter((r) => r.to === id).length, fanOut = (id) => modDeps.filter((r) => r.from === id).length;
      const unstable = (id) => fanOut(id) / Math.max(1, fanIn(id) + fanOut(id));
      for (const r of modDeps) {
        if (fanIn(r.from) < 2 || unstable(r.from) + 0.3 > unstable(r.to) || modChurn.get(r.to) <= modChurn.get(r.from)) continue;
        const reach = dependents(r.from, modDeps).size;
        add("unstable-dependency", "warn", "坏范式", [r.id, r.from, r.to], `${names([r.from])[0]} 被 ${fanIn(r.from)} 个模块依赖，却依赖常变的 ${names([r.to])[0]}`,
          `${names([r.to])[0]} 近期改了 ${modChurn.get(r.to)} 次（${names([r.from])[0]} 自己只改了 ${modChurn.get(r.from)} 次），而且依赖它的模块很少，没人逼它保持稳定。它一变，${names([r.from])[0]} 和依赖 ${names([r.from])[0]} 的 ${reach} 个模块都可能受牵连。`,
          `让 ${names([r.from])[0]} 依赖一个稳定的接口，由 ${names([r.to])[0]} 去实现它。`,
          { gain: { value: reach, unit: "objects", basis: "computed", text: `每次变动牵连 ${reach} 个模块` } });
      }
    }

    // Files that are both big and leaned on by many.
    const fileDeps = deps.filter((r) => (ix.ent.get(r.from) || {}).kind === "file" && (ix.ent.get(r.to) || {}).kind === "file" && !(r.attrs || {}).typeOnly && !isTestCode(ix.ent.get(r.from)));
    for (const f of ofKind(graph, ["file"])) {
      const users = uniq(fileDeps.filter((r) => r.to === f.id).map((r) => r.from));
      if (users.length < T.fanIn || !f.metrics || f.metrics.loc < T.godLoc || (f.attrs || {}).test) continue;
      add("god-file", "warn", "坏范式", [f.id], `${f.name}：${f.metrics.loc} 行，被 ${users.length} 个文件依赖`, "又大又被到处依赖：任何改动都要考虑所有使用方，而使用方多半只用到它的一小部分。", "按使用方分组，把各组只用到的部分拆成单独的文件。",
        { gain: { value: users.length, unit: "objects", basis: "computed", text: `牵连 ${users.length} 个文件` }, effort: { files: 1 + users.length, lines: f.metrics.loc } });
    }

    // The longest chain of modules a call has to pass through.
    const next = new Map(mods.map((m) => [m.id, modDeps.filter((r) => r.from === m.id).map((r) => r.to)]));
    const memo = new Map(), onPath = new Set();
    const longest = (id) => {
      if (memo.has(id)) return memo.get(id);
      if (onPath.has(id)) return [];
      onPath.add(id);
      let best = [];
      for (const n of next.get(id) || []) { const p = longest(n); if (p.length > best.length) best = p; }
      onPath.delete(id);
      const path = [id, ...best];
      memo.set(id, path);
      return path;
    };
    const chain = mods.map((m) => longest(m.id)).sort((a, b) => b.length - a.length)[0] || [];
    if (chain.length >= T.chain) {
      add("deep-chain", "info", "坏范式", chain, `依赖链有 ${chain.length} 层：${names(chain).join(" → ")}`, "最上面的模块要穿过这么多层才到最底层。最底层的一个改动要一层层传上来，定位问题时也要一层层往下找。", "看看中间有没有只做转发的层，可以合并或跳过。",
        { gain: { value: chain.length, unit: "objects", basis: "computed", text: `${chain.length} 层` } });
    }

    /* ---- the test stream: what ties the code, and the model of it, to something that runs ---- */
    // Judged only where tests were collected at all; a graph without them says so in streams(), not here.
    const verifies = relsOf(graph, ["verifies"]);
    if (verifies.length) {
      const guarded = new Set(verifies.map((r) => r.to));
      const isGuarded = (f) => guarded.has(f.id) || kids(ix, f.id).some((c) => guarded.has(c.id));
      const bare = ofKind(graph, ["file"]).filter((f) => !isTestCode(f) && f.metrics && f.metrics.churn > 0 && f.metrics.complexity >= T.complexity && !isGuarded(f) && !(f.metrics.coverage > 0))
        .sort((a, b) => b.metrics.complexity * b.metrics.churn - a.metrics.complexity * a.metrics.churn).slice(0, T.listed);
      for (const f of bare) {
        add("untested-hotspot", f.metrics.complexity >= T.complexity * 2 ? "warn" : "info", "测试", [f.id], `${f.name}：没有任何测试引用它`,
          `复杂度 ${f.metrics.complexity}、近期改了 ${f.metrics.churn} 次，而采集到的测试没有一个引用这个文件。每次改动都没有东西告诉你有没有改坏。`,
          "先为它现有的行为补上测试，再去改它。",
          { gain: { value: f.metrics.complexity * f.metrics.churn, unit: "unguarded", basis: "computed", text: `复杂度 ${f.metrics.complexity} × 改动 ${f.metrics.churn} 次` }, effort: { files: 1 } });
      }
      for (const e of ofKind(graph, ["function"])) {
        const m = e.metrics || {};
        if (m.coverage !== 0 || isTestCode(e) || !(m.complexity >= T.complexity)) continue;
        const churn = churnOf(e);
        add("uncovered-function", "warn", "测试", [e.id], `${e.name} 一行都没有被测试跑到`,
          `覆盖率报告（${(e.attrs || {}).coverageFrom}）里，这个函数没有一行被执行过，而它的复杂度是 ${m.complexity}。`, "为它的主要分支各补一条测试。",
          { gain: { value: m.complexity * Math.max(1, churn), unit: "unguarded", basis: "computed", text: churn ? `复杂度 ${m.complexity} × 改动 ${churn} 次` : `复杂度 ${m.complexity}` }, effort: { files: 1 } });
      }
      const skipped = ofKind(graph, ["file"]).filter((f) => (f.metrics || {}).skipped > 0);
      if (skipped.length) {
        const n = skipped.reduce((sum, f) => sum + f.metrics.skipped, 0);
        add("skipped-tests", "info", "测试", skipped.map((f) => f.id), `${n} 条测试被跳过，分布在 ${skipped.length} 个文件里`,
          `被跳过的测试不会失败，也就什么都不保证：${skipped.slice(0, 4).map((f) => `${f.name}（${f.metrics.skipped} 条）`).join("、")}${skipped.length > 4 ? " 等" : ""}。`, "逐条确认：还有用就恢复，没用就删掉。");
      }
      // Rules are checked against the model; only a test says the code still behaves like the model.
      const pinned = new Set(verifies.flatMap((r) => (r.attrs || {}).rules || []));
      const walked = new Set(verifies.flatMap((r) => (r.attrs || {}).transitions || []));
      const results = checkInvariants(graph).filter((x) => !String(x.id).startsWith("type:"));
      for (const m of ofKind(graph, ["machine"])) {
        const mine = results.filter((x) => x.machine === m.id);
        const loose = mine.filter((x) => x.status === "proved" && !pinned.has(x.id));
        if (loose.length) add("unpinned-rule", "warn", "测试", [m.id, ...loose.map((x) => x.id)], `${m.name}：${loose.length} 条规则只在模型里成立，没有测试钉住`,
          `${loose.slice(0, 3).map((x) => `“${x.invariant.name}”`).join("、")}${loose.length > 3 ? " 等" : ""}已在模型里穷举通过，但没有一条测试标明在验证它们。代码改了而模型没跟着改，这些“通过”就不再说明什么。`,
          "为每条规则写一条测试，并在图谱里用 verifies 关系标明它验证的是哪条规则。");
        const open = mine.filter((x) => x.status === "refuted" && !pinned.has(x.id));
        if (open.length) add("unregressed-counterexample", "warn", "测试", [m.id, ...open.map((x) => x.id)], `${m.name}：${open.length} 个反例没有回归测试`,
          `${open.slice(0, 3).map((x) => `“${x.invariant.name}”`).join("、")}${open.length > 3 ? " 等" : ""}有反例路径，却没有一条测试按这条路径走。修好之后没有东西防止它再坏。`,
          "把反例路径写成一条测试（先失败），修好代码后它通过，并用 verifies 关系标到这条规则上。");
        const sid = new Set(kids(ix, m.id, "state").map((x) => x.id));
        const trans = relsOf(graph, ["transition"]).filter((r) => sid.has(r.from) && sid.has(r.to));
        const unwalked = trans.filter((r) => !walked.has(r.id));
        if (trans.length && unwalked.length) add("untested-transition", "info", "测试", [m.id, ...unwalked.map((r) => r.id)], `${m.name}：${trans.length} 条流转里有 ${unwalked.length} 条没有测试走过`,
          "没有测试走过的流转，前提条件和对变量的修改只存在于图谱里，没有东西确认代码真的这样做。", "按测试清单补齐：每条流转至少被一条测试走到一次。");
      }
    }

    /* ---- the dependency stream: what is leaned on, what is carried for nothing, what was written again ---- */
    const pkgs = ofKind(graph, ["package"]);
    const useRels = relsOf(graph, ["uses"]);
    if (pkgs.length && useRels.length) {
      const usersOf = (p) => useRels.filter((r) => r.to === p.id);
      const sites = (p) => usersOf(p).reduce((n, r) => n + ((r.attrs || {}).count || 1), 0);
      const list = (ps) => `${names(ps.slice(0, 6).map((p) => p.id)).join("、")}${ps.length > 6 ? " 等" : ""}`;
      // Import names and package names only line up reliably for npm.
      const npm = pkgs.filter((p) => ((p.attrs || {}).ecosystem || "npm") === "npm");
      const runtime = npm.filter((p) => (p.attrs || {}).declared !== false && !(p.attrs || {}).dev && !(p.attrs || {}).manifest && !/^@types\//.test(p.name));
      const idle = runtime.filter((p) => !usersOf(p).length);
      if (idle.length) add("unused-dependency", "info", "依赖", idle.map((p) => p.id), `${idle.length} 个库声明了，却没有代码引用：${list(idle)}`,
        "清单里写着它们是运行时依赖，但采集到的代码没有一处引用。它们可能是被配置文件、命令行或动态加载用到的，所以这只是疑点。", "逐个确认：真没用就从清单里删掉；是被配置或命令行用到的，就在发现里写明。", { suspect: true });
      // Without any manifest there is nothing to be missing from.
      const ghost = npm.some((p) => (p.attrs || {}).declared !== false) ? npm.filter((p) => (p.attrs || {}).declared === false && usersOf(p).length) : [];
      if (ghost.length) add("undeclared-dependency", "warn", "依赖", ghost.map((p) => p.id), `${ghost.length} 个库被代码引用，却没有写进清单：${list(ghost)}`,
        "它们现在能用，只是因为别的库顺带把它们装了进来。那个库一升级，这里就可能断。", "把它们写进清单，或改用已经声明的库。");
      const twice = pkgs.filter((p) => ((p.attrs || {}).versions || []).length > 1);
      if (twice.length) add("duplicate-version", "info", "依赖", twice.map((p) => p.id), `${twice.length} 个库同时装了多个版本：${list(twice)}`,
        `${twice.slice(0, 3).map((p) => `${p.name}（${p.attrs.versions.join("、")}）`).join("；")}。同一个库的两份代码都会被打包，行为也可能不一致。`, "对齐版本范围，让它们解析到同一个版本。");
      const thin = runtime.filter((p) => { const n = sites(p); return n > 0 && n <= T.thinUses; });
      if (thin.length) add("thin-usage", "info", "依赖", thin.map((p) => p.id), `${thin.length} 个库整个项目只用了一两处：${list(thin)}`,
        "为一两处用途背一个依赖，要跟着它升级、处理它的问题。用到的那点功能如果十来行就能写完，不一定值得。这是疑点，要看用到的是什么。", "看一眼用到的地方：是核心能力就留着；只是一个小工具函数，可以自己写或换成已有的库。", { suspect: true });
      const heldBy = holders(graph).up;
      const spread = pkgs.map((p) => {
        const fs = uniq(usersOf(p).map((r) => r.from).filter((x) => ix.ent.has(x) && !isTestCode(ix.ent.get(x))));
        return { p, files: fs, mods: uniq(fs.map((x) => heldBy.get(x)).filter(Boolean)) };
      }).filter((x) => x.files.length >= T.scatterFiles && x.mods.length >= T.scatterModules).sort((a, b) => b.files.length - a.files.length).slice(0, 5);
      for (const x of spread) add("scattered-dependency", "info", "依赖", [x.p.id], `${x.p.name} 被 ${x.files.length} 个文件直接引用，没有一处收口`,
        `分布在 ${x.mods.length} 个模块里。它的接口一变、或者想换掉它，这 ${x.files.length} 个文件都要改。`, "如果它是可能被替换的东西（请求、日期、存储之类），让各处通过项目自己的一个文件来用它。它就是项目的地基（比如界面框架）时不用管。",
        { gain: { value: x.files.length, unit: "objects", basis: "computed", text: `换库要改 ${x.files.length} 个文件` }, effort: { files: x.files.length } });
    }
    // Code that looks like a general-purpose part someone already publishes. Read off how it is written, so a suspicion.
    for (const e of withCode) {
      const w = ((e.attrs || {}).suspects || []).filter((x) => x.kind === "wheel");
      if (!w.length) continue;
      const have = w[0].have && ix.ent.has(w[0].have) ? ix.ent.get(w[0].have) : null;
      add("reinvented", "info", "依赖", [e.id, ...(have ? [have.id] : [])], have ? `项目已经装了 ${have.name}，${e.name} 却又写了一份${w[0].what}` : `${e.name} 疑似造轮子：${w[0].what}`,
        `第 ${lines(w)} 行看起来是通用的“${w[0].what}”${have ? `，而清单里的 ${have.name} 就提供它` : "，这类功能有成熟的现成实现"}。这是按写法找到的疑点：也可能是有意为之（不想多一个依赖、体积、行为有差别）。`,
        have ? `确认行为一致后改用 ${have.name}，删掉这一份。` : "读一下代码：是通用件就换成现成的库并写明依据；是有意自己写的，就在发现里写明理由。", { suspect: true, evidence: spots(e, w) });
    }
    return found;
  }

  function dependents(id, edges) {
    const dist = new Map([[id, 0]]);
    const queue = [id];
    while (queue.length) {
      const v = queue.shift();
      for (const e of edges) if (e.to === v && !dist.has(e.from)) { dist.set(e.from, dist.get(v) + 1); queue.push(e.from); }
    }
    dist.delete(id);
    return dist;
  }

  /** Condition combinations no rule covers, merged where they differ in one condition. */
  function tableGaps(t) {
    const conds = t.conditions || [];
    if (!conds.length || conds.length > 8) return [];
    let combos = [{}];
    for (const c of conds) combos = combos.flatMap((p) => c.values.map((v) => ({ ...p, [c.id]: v })));
    const covered = (combo) => (t.rules || []).some((r) => conds.every((c) => r.when[c.id] === undefined || r.when[c.id] === combo[c.id]));
    let gaps = combos.filter((c) => !covered(c));
    let merged = true;
    while (merged) {
      merged = false;
      outer: for (const c of conds) {
        const key = (g) => conds.filter((x) => x.id !== c.id).map((x) => String(g[x.id])).join("|");
        const groups = new Map();
        for (const g of gaps) {
          if (g[c.id] === undefined) continue;
          const k = key(g);
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(g);
        }
        for (const list of groups.values()) {
          if (list.length === c.values.length) {
            const keep = { ...list[0] };
            delete keep[c.id];
            gaps = gaps.filter((g) => !list.includes(g)).concat([keep]);
            merged = true;
            break outer;
          }
        }
      }
    }
    return gaps.map((when) => ({ id: `gap:${t.id}:${conds.map((c) => when[c.id] === undefined ? "*" : when[c.id]).join(",")}`, when }));
  }

  /** Detector findings, with the agent's wording laid over the ones it annotated. */
  function mergeFindings(graph) {
    const auto = runDetectors(graph);
    const used = new Set();
    const out = [];
    for (const f of graph.findings || []) {
      if (!f.detector) { out.push(f); continue; }
      let best = null, score = 0;
      for (const g of auto) {
        if (g.detector !== f.detector || used.has(g)) continue;
        const n = g.targets.filter((t) => f.targets.includes(t)).length;
        if (n > score) { best = g; score = n; }
      }
      if (best) {
        used.add(best);
        // What the agent wrote wins; where the detector found the code is kept beside it.
        const evidence = [...(f.evidence || []), ...best.evidence.filter((e) => !(f.evidence || []).some((x) => x.file === e.file && x.line === e.line))];
        out.push({ ...best, ...f, evidence, targets: uniq([...f.targets, ...best.targets]), auto: true, annotated: true });
      } else out.push({ ...f, unconfirmed: true });
    }
    for (const g of auto) if (!used.has(g)) out.push(g);
    return out.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  }

  /**
   * Bronze to silver: lays graph fragments over each other into one graph. Every section is carried over,
   * the inputs are recorded, and a later fragment cannot silently change what a script measured.
   */
  const SECTIONS = ["layers", "entities", "relations", "traces", "tables", "invariants", "paradigms", "scenarios", "goals", "findings"];
  const MEASURED = ["kind", "from", "to", "source", "origin"];
  function mergeParts(parts) {
    const graph = { meta: { schema: SCHEMA } };
    for (const key of SECTIONS) graph[key] = [];
    const at = {}, measured = new Set(), conflicts = [], inputs = [];
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const { name, digest, graph: part } of parts) {
      const collector = (part.meta || {}).collector || null;
      const meta = { ...(part.meta || {}) };
      delete meta.collector; delete meta.inputs; delete meta.conflicts; delete meta.previous;
      Object.assign(graph.meta, meta);
      const input = { file: name, by: collector || "agent", items: SECTIONS.reduce((n, k) => n + (part[k] || []).length, 0) };
      if (digest) input.digest = digest;
      inputs.push(input);
      for (const key of SECTIONS) {
        at[key] = at[key] || new Map();
        for (const item of part[key] || []) {
          const old = at[key].get(item.id);
          if (!old) {
            const copy = { ...item };
            at[key].set(item.id, copy);
            graph[key].push(copy);
            if (collector) measured.add(`${key}:${item.id}`);
            continue;
          }
          const guarded = !collector && measured.has(`${key}:${item.id}`);
          const reject = (field, kept, rejected) => conflicts.push({ id: item.id, field, kept, rejected, from: name });
          for (const [k, v] of Object.entries(item)) {
            if (k === "metrics" || k === "attrs") {
              const next = { ...(old[k] || {}) };
              for (const [mk, mv] of Object.entries(v || {})) {
                if (guarded && k === "metrics" && mk in next && !same(next[mk], mv)) reject(`metrics.${mk}`, next[mk], mv);
                else next[mk] = mv;
              }
              old[k] = next;
            } else if (guarded && MEASURED.includes(k) && k in old && !same(old[k], v)) reject(k, old[k], v);
            else old[k] = v;
          }
        }
      }
    }
    graph.meta.schema = SCHEMA;
    graph.meta.inputs = inputs;
    if (conflicts.length) graph.meta.conflicts = conflicts;
    return graph;
  }

  /* ---------- rules (invariants): a tiny expression language and an exhaustive checker ---------- */
  const TOKEN = /\s*(=>|\|\||&&|==|!=|<=|>=|[()<>!+\-]|\d+(?:\.\d+)?|'[^']*'|"[^"]*"|[A-Za-z_\u4e00-\u9fff][\w\u4e00-\u9fff]*)/y;
  /** Parses `state == '已发货' => paid && count <= 1` into a small tree. Throws with a readable message. */
  function parseExpr(src) {
    const text = String(src);
    const toks = [];
    let pos = 0;
    while (text.slice(pos).trim() !== "") {
      TOKEN.lastIndex = pos;
      const m = TOKEN.exec(text);
      if (!m) throw new Error(`表达式“${text}”第 ${pos + 1} 个字符附近无法识别`);
      toks.push(m[1]);
      pos = TOKEN.lastIndex;
    }
    let i = 0;
    const eat = (t) => (toks[i] === t ? (i++, true) : false);
    const bin = (next, ops) => () => { let a = next(); while (ops.includes(toks[i])) { const op = toks[i++]; a = { op, a, b: next() }; } return a; };
    const primary = () => {
      const t = toks[i++];
      if (t === undefined) throw new Error(`表达式“${text}”不完整`);
      if (t === "(") { const e = imp(); if (!eat(")")) throw new Error(`表达式“${text}”缺少右括号`); return e; }
      if (/^\d/.test(t)) return { lit: Number(t) };
      if (t[0] === "'" || t[0] === '"') return { lit: t.slice(1, -1) };
      if (t === "true" || t === "false") return { lit: t === "true" };
      if (/^[A-Za-z_\u4e00-\u9fff]/.test(t)) return { ref: t };
      throw new Error(`表达式“${text}”里的“${t}”位置不对`);
    };
    const unary = () => (eat("-") ? { op: "neg", a: unary() } : primary());
    const add = bin(unary, ["+", "-"]);
    const cmp = () => { const a = add(); if (["==", "!=", "<", "<=", ">", ">="].includes(toks[i])) { const op = toks[i++]; return { op, a, b: add() }; } return a; };
    const not = () => (eat("!") ? { op: "!", a: not() } : cmp());
    const and = bin(not, ["&&"]);
    const or = bin(and, ["||"]);
    const imp = () => { const a = or(); return eat("=>") ? { op: "=>", a, b: imp() } : a; };
    const tree = imp();
    if (i < toks.length) throw new Error(`表达式“${text}”里的“${toks[i]}”位置不对`);
    return tree;
  }
  function exprRefs(t, out) {
    out = out || new Set();
    if (!t) return out;
    if (t.ref) out.add(t.ref);
    if (t.a) exprRefs(t.a, out);
    if (t.b) exprRefs(t.b, out);
    return out;
  }
  function evalExpr(t, env) {
    if ("lit" in t) return t.lit;
    if (t.ref) return env[t.ref];
    const a = evalExpr(t.a, env);
    switch (t.op) {
      case "!": return !a;
      case "neg": return -a;
      case "&&": return a && evalExpr(t.b, env);
      case "||": return a || evalExpr(t.b, env);
      case "=>": return !a || evalExpr(t.b, env);
    }
    const b = evalExpr(t.b, env);
    switch (t.op) {
      case "==": return a === b;
      case "!=": return a !== b;
      case "<": return a < b;
      case "<=": return a <= b;
      case ">": return a > b;
      case ">=": return a >= b;
      case "+": return a + b;
      default: return a - b;
    }
  }
  const TLA_OPS = { "&&": "/\\", "||": "\\/", "==": "=", "!=": "#", "<=": "=<" };
  function exprToTla(t) {
    if ("lit" in t) return typeof t.lit === "boolean" ? (t.lit ? "TRUE" : "FALSE") : typeof t.lit === "string" ? JSON.stringify(t.lit) : String(t.lit);
    if (t.ref) return t.ref;
    if (t.op === "!") return `~(${exprToTla(t.a)})`;
    if (t.op === "neg") return `-(${exprToTla(t.a)})`;
    return `(${exprToTla(t.a)} ${TLA_OPS[t.op] || t.op} ${exprToTla(t.b)})`;
  }

  /** A machine as states, declared variables and guarded transitions; `problem` says why it cannot be explored. */
  function machineModel(graph, ix, m) {
    const states = kids(ix, m.id, "state");
    const sid = new Set(states.map((s) => s.id));
    const vars = (m.attrs || {}).vars || [];
    const known = new Set(["state", ...vars.map((v) => v.name)]);
    let problem = states.length ? null : "规则所指的对象没有可穷举的状态机数据";
    const unknown = (tree, what) => { for (const r of exprRefs(tree)) if (!known.has(r) && !problem) problem = `${what}用到了状态机没有声明的变量 ${r}`; };
    const trans = relsOf(graph, ["transition"]).filter((r) => sid.has(r.from) && sid.has(r.to)).map((r) => {
      const attrs = r.attrs || {};
      const t = { r, guard: null, effect: [] };
      try {
        if (attrs.guard !== undefined) { t.guard = parseExpr(attrs.guard); unknown(t.guard, `流转 ${r.id} 的前提条件`); }
        for (const [k, v] of Object.entries(attrs.effect || {})) {
          const tree = typeof v === "string" ? parseExpr(v) : { lit: v };
          unknown(tree, `流转 ${r.id} 的变量修改`);
          if (!known.has(k) || k === "state") problem = problem || `流转 ${r.id} 修改了没有声明的变量 ${k}`;
          t.effect.push([k, tree]);
        }
      } catch (e) { problem = problem || e.message; }
      return t;
    });
    const targeted = new Set(trans.filter((t) => t.r.from !== t.r.to).map((t) => t.r.to));
    let initial = states.filter((s) => (s.attrs || {}).initial);
    if (!initial.length) initial = states.filter((s) => !targeted.has(s.id));
    if (states.length && !initial.length) problem = problem || "状态机没有标出初始状态";
    return { m, states, vars, known, trans, initial, problem };
  }

  /** Breadth-first walk over every (state, variable values) the machine can reach, up to `limit`. */
  function explore(model, limit) {
    const { vars, trans } = model;
    const name = new Map(model.states.map((s) => [s.id, s.name]));
    const final = new Set(model.states.filter((s) => (s.attrs || {}).final).map((s) => s.id));
    const keyOf = (s, v) => `${s}|${vars.map((x) => JSON.stringify(v[x.name])).join(",")}`;
    const configs = [], seen = new Map(), succ = [];
    let exhausted = true;
    const push = (s, v, prev, via) => {
      const k = keyOf(s, v);
      if (seen.has(k)) return seen.get(k);
      if (configs.length >= limit) { exhausted = false; return -1; }
      const bad = vars.find((x) => !x.values.includes(v[x.name]));
      configs.push({ s, v, prev, via, bad: bad ? bad.name : null });
      seen.set(k, configs.length - 1);
      return configs.length - 1;
    };
    const init = Object.fromEntries(vars.map((x) => [x.name, x.init]));
    for (const s of model.initial) push(s.id, init, -1, null);
    for (let i = 0; i < configs.length; i++) {
      const c = configs[i];
      succ[i] = [];
      if (c.bad) continue;
      const env = { ...c.v, state: name.get(c.s) };
      for (const t of trans) {
        if (t.r.from !== c.s || (t.guard && !evalExpr(t.guard, env))) continue;
        const v = { ...c.v };
        for (const [k, tree] of t.effect) v[k] = evalExpr(tree, env);
        const j = push(t.r.to, v, i, t.r);
        if (j >= 0) succ[i].push(j);
      }
    }
    const path = (i) => {
      const steps = [];
      for (let k = i; k >= 0; k = configs[k].prev) {
        const c = configs[k];
        steps.unshift({ state: c.s, name: name.get(c.s), vars: c.v, via: c.via ? c.via.id : null, label: c.via ? c.via.label || (ix_event(model, c.via)) : null });
      }
      return steps;
    };
    return { configs, succ, exhausted, path, name, final, env: (c) => ({ ...c.v, state: name.get(c.s) }) };
  }
  const ix_event = (model, r) => (r.attrs || {}).event || "";

  const DEFAULT_LIMIT = 20000;
  /** Checks every rule against its machine. Result status: proved, refuted or unchecked (with the reason). */
  function checkInvariants(graph, opt) {
    const limit = (opt && opt.limit) || DEFAULT_LIMIT;
    const ix = index(graph);
    const runs = new Map();
    const out = [];
    const runOf = (m) => {
      if (!runs.has(m.id)) {
        const model = machineModel(graph, ix, m);
        runs.set(m.id, { model, run: model.problem ? null : explore(model, limit) });
      }
      return runs.get(m.id);
    };
    const bounded = (x) => `只穷举了前 ${x.configs.length} 种情况就到了上限，未穷尽，不能算通过`;
    for (const inv of graph.invariants || []) {
      const m = ix.ent.get(inv.scope);
      const res = { id: inv.id, invariant: inv, machine: m && m.kind === "machine" ? m.id : null, status: "unchecked", reason: null, counterexample: null, explored: 0, exhausted: false };
      out.push(res);
      if (!m || m.kind !== "machine") { res.reason = "规则所指的对象没有可穷举的状态机数据"; continue; }
      let tree = null;
      try { tree = inv.expr !== undefined && inv.expr !== "" ? parseExpr(inv.expr) : null; } catch (e) { res.reason = e.message; continue; }
      if (inv.kind === "safety" && !tree) { res.reason = "只有文字描述，没有可检查的表达式"; continue; }
      const { model, run } = runOf(m);
      if (model.problem) { res.reason = model.problem; continue; }
      const missing = [...exprRefs(tree)].filter((r) => !model.known.has(r));
      if (missing.length) { res.reason = `规则用到了状态机没有声明的变量 ${missing.join("、")}`; continue; }
      res.explored = run.configs.length;
      res.exhausted = run.exhausted;
      let hit = -1;
      if (inv.kind === "safety") hit = run.configs.findIndex((c) => !c.bad && !evalExpr(tree, run.env(c)));
      else if (inv.kind === "deadlock") hit = run.exhausted ? run.configs.findIndex((c, i) => !c.bad && !run.final.has(c.s) && !run.succ[i].length) : -1;
      else if (run.exhausted) {
        // Liveness as "the goal always stays reachable": find the nearest configuration from which it no longer is.
        const goal = (c) => (tree ? !!evalExpr(tree, run.env(c)) : run.final.has(c.s));
        const can = new Set(run.configs.map((c, i) => (!c.bad && goal(c) ? i : -1)).filter((i) => i >= 0));
        let grew = true;
        while (grew) {
          grew = false;
          run.succ.forEach((list, i) => { if (!can.has(i) && list.some((j) => can.has(j))) { can.add(i); grew = true; } });
        }
        hit = run.configs.findIndex((c, i) => !can.has(i));
      }
      if (hit >= 0) { res.status = "refuted"; res.counterexample = run.path(hit); }
      else if (run.exhausted) res.status = "proved";
      else res.reason = bounded(run);
    }
    for (const m of ofKind(graph, ["machine"])) if (((m.attrs || {}).vars || []).length) runOf(m);
    // Declared value ranges are a rule of their own: leaving the range is reported, staying inside is not.
    for (const [id, { model, run }] of runs) {
      if (!run) continue;
      const hit = run.configs.findIndex((c) => c.bad);
      if (hit < 0) continue;
      const v = run.configs[hit].bad;
      out.push({ id: `type:${id}`, invariant: { id: `type:${id}`, name: `${model.m.name}的变量 ${v} 超出了声明的取值范围`, kind: "safety", scope: id, source: model.m.source, origin: "observed" }, machine: id, status: "refuted", reason: null, counterexample: run.path(hit), explored: run.configs.length, exhausted: run.exhausted });
    }
    return out;
  }

  const KIND_OF_RULE = { safety: "永远不该发生", deadlock: "不会卡死", liveness: "最终要发生" };
  /**
   * One list for everything Atlas asserts about the project: detector findings, agent findings and rules.
   * status: refuted (violated, with evidence), proved (exhaustively checked), inferred (agent's judgement), unchecked.
   */
  function claims(graph, opt) {
    const out = mergeFindings(graph).map((f) => ({ ...f, status: f.unconfirmed ? "unchecked" : f.auto && (!f.suspect || f.confirmed) ? "refuted" : "inferred" }));
    for (const res of checkInvariants(graph, opt)) {
      const inv = res.invariant, path = res.counterexample || [];
      const last = path[path.length - 1];
      const walk = path.map((s) => `“${s.name}”`).join(" → ");
      let why = inv.why || "";
      if (res.status === "refuted") {
        why = (inv.kind === "deadlock" ? `从初始状态走 ${path.length - 1} 步到“${last.name}”后没有任何可走的流转，而它不是终态：${walk}。`
          : inv.kind === "liveness" ? `从初始状态走 ${path.length - 1} 步到“${last.name}”后，就再也到不了规则要求的结果：${walk}。`
          : `从初始状态走 ${path.length - 1} 步就能到达违反这条规则的情况：${walk}。`) + (inv.why ? ` ${inv.why}` : "");
      } else if (res.status === "proved") why = `穷举了全部 ${res.explored} 种可达情况，没有一种违反这条规则。`;
      else why = `未检查：${res.reason}。`;
      out.push({
        id: res.id, rule: true, kind: inv.kind, kindName: KIND_OF_RULE[inv.kind] || inv.kind, status: res.status,
        severity: res.status === "refuted" ? inv.severity || "critical" : res.status === "unchecked" ? "info" : null,
        category: "行为", title: inv.name, why,
        fix: inv.fix || (res.status === "refuted" ? "给造成违反的那一步流转补上前提条件，或补全它对变量的修改；如果是规则本身写错了，就修正规则。" : res.status === "unchecked" ? "在状态机上补齐规则用到的变量、取值范围，以及流转的前提条件和变量修改。" : ""),
        targets: uniq([res.id, inv.scope, ...path.map((s) => s.state), ...path.map((s) => s.via).filter(Boolean)]),
        evidence: [inv.source], origin: inv.origin, expr: inv.expr || "", scope: inv.scope, reason: res.reason,
        counterexample: res.counterexample, explored: res.explored, exhausted: res.exhausted,
      });
    }
    for (const a of alignment(graph, opt)) {
      for (const r of a.rules) {
        // Detector findings that are instances of this rule are listed under it instead of beside it.
        const parts = [];
        if (r.status === "refuted" && r.absorbs.length) {
          const match = new Set(r.hits.flatMap((h) => h.match || h.targets));
          for (const f of out) {
            if (f.partOf || !f.auto || !r.absorbs.includes(f.detector) || !f.targets.some((t) => match.has(t))) continue;
            f.partOf = r.id;
            parts.push(f);
          }
        }
        const severity = parts.reduce((w, f) => (ORDER[f.severity] < ORDER[w] ? f.severity : w), parts.length ? "info" : r.severity);
        const evidence = [];
        for (const h of r.hits) if (h.source && h.source.file && evidence.length < 5 && !evidence.some((e) => e.file === h.source.file && e.line === h.source.line)) evidence.push(h.source);
        out.push({
          id: r.id, paradigm: a.id, paradigmName: a.name, status: r.status,
          severity: r.status === "refuted" ? severity : r.status === "unchecked" ? "info" : null,
          category: "范式", title: r.name,
          why: r.status === "refuted" ? `对照${a.name}，有 ${r.hits.length} 处不符合：${r.hits.slice(0, 3).map((h) => h.text).join("；")}${r.hits.length > 3 ? " 等" : ""}。`
            : r.status === "proved" ? `对照${a.name}，检查了全部 ${r.checked} ${r.unit}，没有一处不符合。` : `未检查：${r.reason}。`,
          fix: r.status === "refuted" ? r.fix : r.status === "unchecked" ? "在图谱里补上这条规则需要的数据后重新检查；补不出来就保持未检查。" : "",
          targets: uniq([r.id, a.id, ...r.hits.flatMap((h) => h.targets)]),
          evidence: evidence.length ? evidence : [a.binding.source], origin: a.binding.origin, reason: r.reason,
          hits: r.hits.map((h) => ({ text: h.text, source: h.source || null, targets: h.targets })), parts: parts.map((f) => f.id),
        });
      }
    }
    for (const x of runScenarios(graph)) {
      const sc = x.scenario, last = x.path[x.path.length - 1];
      const walk = x.path.map((p) => `“${p.name}”`).join(" → ");
      out.push({
        id: x.id, scenario: true, status: x.status === "passed" ? "proved" : x.status === "unchecked" ? "unchecked" : "refuted", outcome: x.status,
        severity: x.status === "passed" ? null : x.status === "unchecked" ? "info" : sc.severity || "warn",
        category: "验收", title: sc.name,
        why: x.status === "passed" ? `在模型里按场景走了 ${x.path.length - 1} 步（${walk}），最后满足 ${sc.expect}。`
          : x.status === "failed" ? `在模型里按场景走完（${walk}）后，${sc.expect} 不成立。`
          : x.status === "blocked" ? `在模型里走不通：${x.reason}。已经走到${last ? `“${last.name}”` : "起点"}。` : `未检查：${x.reason}。`,
        fix: x.status === "passed" || x.status === "unchecked" ? "" : "先确认场景写得对；写得对，就是模型里的前提条件或变量修改和需求不一致，回到代码确认哪一边是对的。",
        targets: uniq([x.id, sc.machine, ...x.path.map((p) => p.state), ...x.path.map((p) => p.via).filter(Boolean)]),
        evidence: [sc.source], origin: sc.origin, expr: sc.expect, scope: sc.machine, reason: x.reason, steps: sc.steps,
        counterexample: x.status === "failed" || x.status === "blocked" ? x.path : null,
        walk: x.status === "passed" ? x.path : null,
      });
    }
    const T = limits(graph);
    const pins = pinnedBy(graph);
    for (const c of out) {
      c.stream = streamOf(c);
      if ((c.rule || c.scenario) && pins.has(c.id)) c.tests = pins.get(c.id);
      c.proof = proofOf(c);
      if (c.status !== "proved") c.accept = acceptOf(c, T);
    }
    const rank = (c) => (c.severity ? ORDER[c.severity] : 9);
    return out.sort((a, b) => rank(a) - rank(b));
  }

  /* ---------- streams: every concern runs the same way, collected, unified, concluded ---------- */
  const STREAM_OF_CATEGORY = { 性能: "perf", 复杂度: "complexity", 测试: "tests", 依赖: "deps", 行为: "behaviour", 验收: "accept" };
  const streamOf = (c) => (c.scenario ? "accept" : c.rule ? "behaviour" : c.paradigm ? "structure" : c.detector === "hotspot" ? "complexity" : STREAM_OF_CATEGORY[c.category] || "structure");
  /** Which tests say they check a rule or a scenario, by its id. */
  function pinnedBy(graph) {
    const ix = index(graph);
    const m = new Map();
    for (const r of relsOf(graph, ["verifies"])) {
      const a = r.attrs || {};
      for (const id of [...(a.rules || []), ...(a.scenarios || [])]) {
        if (!m.has(id)) m.set(id, []);
        m.get(id).push({ file: r.source.file, ...(r.source.line ? { line: r.source.line } : {}), name: a.case || (ix.ent.get(r.from) || {}).name || r.from });
      }
    }
    return m;
  }
  /**
   * How far a conclusion has been carried: 0 not checked, 1 someone's reading, 2 worked out from the graph
   * (for a rule: every reachable case of the model), 3 a test says the code does it, 4 seen in a measured run.
   */
  const PROOF = ["未检查", "仅推断", "由图谱算出", "有测试钉住", "运行中实测到"];
  function proofOf(c) {
    const level = c.status === "unchecked" ? 0 : c.status === "inferred" ? 1 : c.gain && c.gain.basis === "measured" ? 4 : (c.tests || []).length ? 3 : 2;
    return { level, name: level === 2 && c.rule ? "模型里穷举过" : level === 2 && c.scenario ? "在模型里走过" : PROOF[level] };
  }
  const NEEDS_TRACE = ["repeated-call", "slow-step", "serial-calls"];
  /** What has to be true for a conclusion to count as dealt with, in words; `acceptance()` decides it. */
  function acceptOf(c, T) {
    if (c.rule) return c.status === "refuted" ? "反例不再走得通（规则变成已穷举通过），并且有一条回归测试钉住它" : "补齐数据后，这条规则得到通过或反例";
    if (c.scenario) return c.status === "unchecked" ? "补齐模型后，场景可以重放" : "按场景走得通，并且走完后条件成立";
    if (c.paradigm) return c.status === "refuted" ? "列出的每一处都不再违反" : "补齐数据后，这条要求得到通过或违反";
    const by = {
      "repeated-call": "重新采集的同一条请求轨迹里，这个调用不再重复", "n-plus-one": "循环里不再逐个调用；有经过这里的轨迹时，轨迹里也不再重复",
      "slow-step": `重新采集的轨迹里，这一步占不到全程的 ${Math.round(T.slowShare * 100)}%`, "serial-calls": "重新采集的轨迹里，这几个调用同时进行",
      "complex-function": `复杂度低于 ${T.complexity}，嵌套少于 ${T.depth} 层，长度少于 ${T.functionLoc} 行`, quadratic: "循环里不再逐个查找或排序，或确认数据规模恒定且很小",
      hotspot: "复杂度或改动次数不再同时排在全项目前列", cycle: "环上至少一条依赖不再存在", layer: "这条依赖不再存在", "unstable-dependency": "这条依赖改为指向稳定的接口", duplicate: "重复的代码块不再被采集到",
      "dead-file": "文件已删除，或出现了引用它的代码", "untested-hotspot": "至少有一个测试文件引用它", "uncovered-function": "覆盖率报告里它有被执行到的行",
      "unpinned-rule": "每条规则都有测试标明在验证它", "unregressed-counterexample": "每个反例都有一条测试按它的路径走", "untested-transition": "每条流转都被至少一条测试走过",
      "skipped-tests": "没有被跳过的测试", "unused-dependency": "从清单里删掉，或代码里出现了对它的引用", "undeclared-dependency": "写进清单，或不再被引用",
      "duplicate-version": "只解析到一个版本", "scattered-dependency": "直接引用它的文件降到一处", reinvented: "这段代码不在了，对应的库被引用；或写明了保留它的理由",
    };
    return by[c.detector] || "重新采集后，这条结论不再出现";
  }

  /** Replays each acceptance scenario on the model: passed, failed (ran, the expectation does not hold), blocked (cannot be walked) or unchecked. */
  function runScenarios(graph) {
    const ix = index(graph);
    return (graph.scenarios || []).map((sc) => {
      const res = { id: sc.id, scenario: sc, status: "unchecked", reason: null, path: [] };
      const sim = simulator(graph, sc.machine);
      if (!sim.ok) { res.reason = sim.reason; return res; }
      let tree;
      try { tree = parseExpr(sc.expect); } catch (e) { res.reason = e.message; return res; }
      const given = sc.given || {};
      const start = { ...sim.current(), vars: { ...sim.current().vars } };
      for (const [k, v] of Object.entries(given)) {
        if (k === "state") {
          const st = kids(ix, sc.machine, "state").find((x) => x.name === v || x.id === v);
          if (!st) { res.reason = `场景的起始状态 ${v} 不在状态机里`; return res; }
          start.state = st.id; start.name = st.name;
        } else if (!(k in start.vars)) { res.reason = `场景给定了状态机没有声明的变量 ${k}`; return res; }
        else start.vars[k] = v;
      }
      const unknown = [...exprRefs(tree)].filter((r) => r !== "state" && !(r in start.vars));
      if (unknown.length) { res.reason = `场景的条件用到了状态机没有声明的变量 ${unknown.join("、")}`; return res; }
      sim.load([start]);
      for (let i = 0; i < (sc.steps || []).length; i++) {
        const want = sc.steps[i];
        const options = sim.actions().filter((a) => a.label === want || a.id === want);
        const a = options.find((x) => x.enabled) || options[0];
        res.path = sim.history();
        if (!a) { res.status = "blocked"; res.reason = `第 ${i + 1} 步“${want}”在“${sim.current().name}”下没有这个动作`; return res; }
        if (!a.enabled) { res.status = "blocked"; res.reason = `第 ${i + 1} 步“${want}”的前提不满足：${a.guard}`; return res; }
        sim.step(a.id);
      }
      res.path = sim.history();
      const c = sim.current();
      res.status = evalExpr(tree, { ...c.vars, state: c.name }) ? "passed" : "failed";
      return res;
    });
  }

  /**
   * The tests a machine calls for, worked out from the same model the checker explores: the fewest paths that
   * take every transition once, one refusal per guard, and one path per counterexample. Framework-neutral steps;
   * a case is `done` when collected tests already say they cover it.
   */
  function testPlan(graph, machineId) {
    const ix = index(graph);
    const m = ix.ent.get(machineId);
    if (!m || m.kind !== "machine") return { ok: false, reason: "这不是一个状态机" };
    const model = machineModel(graph, ix, m);
    if (model.problem) return { ok: false, reason: model.problem };
    const run = explore(model, DEFAULT_LIMIT);
    const verifies = relsOf(graph, ["verifies"]);
    const walked = new Set(verifies.flatMap((r) => (r.attrs || {}).transitions || []));
    const refused = new Set(verifies.flatMap((r) => (r.attrs || {}).rejects || []));
    const pinned = new Set(verifies.flatMap((r) => (r.attrs || {}).rules || []));
    const label = (t) => t.r.label || (t.r.attrs || {}).event || run.name.get(t.r.to);
    const stepsOf = (path) => path.slice(1).map((p, i) => ({ event: p.label || run.name.get(p.state), from: path[i].name, to: p.name, vars: p.vars, via: p.via }));
    const given = { state: (model.initial[0] || {}).name, vars: Object.fromEntries(model.vars.map((v) => [v.name, v.init])) };
    const reach = [], guards = [], unreachable = [];
    for (const t of model.trans) {
      const at = run.configs.findIndex((c) => !c.bad && c.s === t.r.from && (!t.guard || evalExpr(t.guard, run.env(c))));
      if (at < 0) { if (run.exhausted) unreachable.push({ id: t.r.id, event: label(t), from: run.name.get(t.r.from) }); }
      else {
        const c = run.configs[at], env = run.env(c), vars = { ...c.v };
        for (const [k, tree] of t.effect) vars[k] = evalExpr(tree, env);
        const path = [...run.path(at), { state: t.r.to, name: run.name.get(t.r.to), vars, via: t.r.id, label: label(t) }];
        reach.push({ t, path, covers: uniq(path.map((p) => p.via).filter(Boolean)) });
      }
      if (!t.guard) continue;
      const no = run.configs.findIndex((c) => !c.bad && c.s === t.r.from && !evalExpr(t.guard, run.env(c)));
      if (no >= 0) guards.push({ t, path: run.path(no) });
    }
    const cases = [], covered = new Set();
    for (const x of reach.sort((a, b) => b.path.length - a.path.length)) {
      if (x.covers.every((id) => covered.has(id))) continue;
      x.covers.forEach((id) => covered.add(id));
      const last = x.path[x.path.length - 1];
      cases.push({ kind: "transition", title: `走到“${last.name}”（经过 ${x.covers.length} 条流转）`, given, steps: stepsOf(x.path), expect: { state: last.name, vars: last.vars }, covers: x.covers, done: x.covers.every((id) => walked.has(id)) });
    }
    cases.reverse();
    for (const g of guards) {
      const last = g.path[g.path.length - 1];
      cases.push({ kind: "guard", title: `在“${last.name}”下，“${label(g.t)}”应当被拒绝`, given, steps: stepsOf(g.path), reject: { event: label(g.t), guard: String(g.t.r.attrs.guard) }, expect: { state: last.name, vars: last.vars }, covers: [g.t.r.id], done: refused.has(g.t.r.id) });
    }
    for (const res of checkInvariants(graph)) {
      if (res.machine !== machineId || res.status !== "refuted") continue;
      const last = res.counterexample[res.counterexample.length - 1];
      cases.push({ kind: "regression", title: `回归：${res.invariant.name}`, given, steps: stepsOf(res.counterexample), expect: { state: last.name, vars: last.vars }, breaks: res.invariant.expr || res.invariant.name, rule: res.id, covers: [], done: pinned.has(res.id) });
    }
    cases.forEach((c, i) => (c.id = `case:${machineId}:${i + 1}`));
    return { ok: true, machine: { id: m.id, name: m.name, source: m.source }, exhausted: run.exhausted, total: model.trans.length, walked: model.trans.filter((t) => walked.has(t.r.id)).length, unreachable, cases, todo: cases.filter((c) => !c.done).length };
  }

  /**
   * After a change: for each conclusion that was open last time (or each declared goal), whether its condition is now
   * met, not met, or cannot be decided from what was collected; and the three gates no change may break.
   */
  function acceptance(before, graph, list) {
    const all = list || claims(graph);
    const now = new Map(all.filter((c) => !c.partOf).map((c) => [c.id, c]));
    const bad = (c) => !!c && (c.status === "refuted" || (c.status === "inferred" && c.severity !== "info"));
    const goals = (graph.goals || []).map((g) => g.claim);
    const ids = goals.length ? uniq(goals) : Object.keys(before.claims || {}).filter((id) => bad(before.claims[id]));
    const traces = new Set((graph.traces || []).map((t) => t.id));
    const items = ids.map((id) => {
      const was = (before.claims || {})[id], c = now.get(id);
      const out = (verdict, reason) => ({ id, title: (c || was || {}).title || id, verdict, reason });
      if (!was && !c) return out("undecided", "上一次和这一次的结论里都没有这一条");
      if (bad(c)) return out("unmet", "这条结论仍然成立");
      if (c && c.status === "unchecked") return out("undecided", c.reason || "现在是未检查");
      if (c && c.rule && was && was.status === "refuted" && c.proof.level < 3) return out("unmet", "反例已经走不通，但还没有回归测试钉住它");
      if (!c && was && was.trace && !traces.has(was.trace)) return out("undecided", `它是在轨迹 ${was.trace} 上测到的，这次没有采集这条轨迹`);
      if (!c && was && (was.rule || was.level >= 3)) return out("undecided", "原规则或证据已不在这次图谱里，不能当作修好");
      return out("met", c ? "已通过" : "这条结论不再出现");
    });
    const d = diff(before, graph, all);
    const gates = { added: d.added, weakened: d.weakened, downgraded: d.downgraded };
    const n = (v) => items.filter((x) => x.verdict === v).length;
    return {
      declared: goals.length > 0, items, met: n("met"), unmet: n("unmet"), undecided: n("undecided"), gates,
      ok: !gates.added.length && !gates.weakened.length && !gates.downgraded.length && (!goals.length || items.every((x) => x.verdict === "met")),
    };
  }

  /**
   * One row per stream, one cell per tier: what was collected (bronze), what the graph holds of it (silver),
   * what was concluded (gold). An empty cell is where that stream stops in this project.
   */
  const STREAMS = [
    { id: "structure", name: "结构" }, { id: "behaviour", name: "行为" }, { id: "perf", name: "性能" }, { id: "complexity", name: "复杂度" },
    { id: "tests", name: "测试" }, { id: "deps", name: "依赖" }, { id: "accept", name: "验收" },
  ];
  function streams(graph, list) {
    const all = (list || claims(graph)).filter((c) => !c.partOf);
    const count = (kinds) => ofKind(graph, kinds).length, rels = (kinds) => relsOf(graph, kinds).length;
    const cell = (n, text) => ({ state: n ? "ok" : "empty", text: n ? text : "没有" });
    const gold = (id) => {
      const mine = all.filter((c) => c.stream === id);
      const open = mine.filter((c) => c.status === "refuted" || c.status === "inferred").length, passed = mine.filter((c) => c.status === "proved").length, un = mine.filter((c) => c.status === "unchecked").length;
      return { state: mine.length ? (open ? "warn" : "ok") : "empty", text: mine.length ? [open ? `${open} 条待处理` : "", passed ? `${passed} 条通过` : "", un ? `${un} 条未检查` : ""].filter(Boolean).join("，") : "没有结论" };
    };
    const files = ofKind(graph, ["file"]);
    const testFiles = files.filter((f) => (f.attrs || {}).test);
    const cases = testFiles.reduce((n, f) => n + ((f.metrics || {}).cases || 0), 0);
    const covered = files.filter((f) => (f.metrics || {}).coverage !== undefined);
    const report = covered.length ? (covered[0].attrs || {}).coverageFrom : null;
    const fns = ofKind(graph, ["function"]).filter((e) => e.metrics && e.metrics.complexity);
    const churned = files.filter((f) => (f.metrics || {}).churn > 0).length;
    const traces = graph.traces || [], measured = traces.filter((t) => t.measured).length;
    const suspects = graph.entities.reduce((n, e) => n + ((e.attrs || {}).suspects || []).filter((x) => x.kind !== "wheel").length, 0);
    const steps = traces.reduce((n, t) => n + (t.steps || []).filter((x) => x.at).length, 0);
    const machines = ofKind(graph, ["machine"]);
    const ix = index(graph);
    const runnable = machines.filter((m) => !machineModel(graph, ix, m).problem && ((m.attrs || {}).vars || []).length).length;
    const verifies = relsOf(graph, ["verifies"]);
    const pins = pinnedBy(graph);
    const pkgs = ofKind(graph, ["package"]);
    const goals = (graph.goals || []).length, scs = (graph.scenarios || []).length;
    const tables = (graph.tables || []).length, flows = uniq(ofKind(graph, ["step"]).map((e) => e.parent)).length;
    const open = all.filter((c) => c.accept && (c.status === "refuted" || c.status === "inferred")).length;
    const prev = graph.meta && graph.meta.previous ? acceptance(graph.meta.previous, graph, all) : null;
    const rows = {
      structure: [cell(files.length + rels(["depends"]), `${files.length} 个文件，${rels(["depends"])} 条引用`), cell(count(["module", "domain", "service"]), `${count(["module"])} 个模块${(graph.layers || []).length ? `，${graph.layers.length} 个分层` : ""}${(graph.paradigms || []).length ? `，${graph.paradigms.length} 个范式声明` : ""}`)],
      behaviour: [cell(count(["state", "step"]) + rels(["transition"]) + tables, [`${count(["state"])} 个状态，${rels(["transition"])} 条流转`, count(["step"]) ? `${count(["step"])} 个分支步骤` : "", tables ? `${tables} 张规则表` : ""].filter(Boolean).join("，")),
        cell(machines.length + flows + tables, [`${machines.length} 个状态机（${runnable} 个可穷举），${(graph.invariants || []).length} 条规则`, flows ? `${flows} 个函数有分支流程` : ""].filter(Boolean).join("，"))],
      perf: [cell(traces.length + suspects, `${traces.length} 条轨迹（${measured} 条实测），${suspects} 处写法疑点`), cell(steps, `${steps} 个步骤对上了代码位置`)],
      complexity: [cell(fns.length + churned, `${fns.length} 个函数有度量，${churned} 个文件有改动记录`), cell(fns.length + churned, "度量已并入图谱")],
      tests: [cell(testFiles.length, `${testFiles.length} 个测试文件${cases ? `，${cases} 条用例` : ""}，${report ? `覆盖率读自 ${report}` : "没有覆盖率报告"}`), cell(verifies.length, `${verifies.length} 条“谁验证谁”，${pins.size} 条规则或场景有测试钉住`)],
      deps: [cell(pkgs.length, `${pkgs.length} 个库，${pkgs.filter((p) => (p.attrs || {}).declared !== false).length} 个写在清单里`), cell(rels(["uses"]), `${rels(["uses"])} 条“谁用了哪个库”`)],
      accept: [cell(goals + scs, `${goals} 个目标，${scs} 个验收场景`), cell(open, `${open} 条待处理的结论各有可判定的条件`)],
    };
    return STREAMS.map((st) => {
      let g = gold(st.id);
      if (st.id === "accept" && prev) g = { state: prev.unmet || prev.gates.added.length ? "warn" : "ok", text: `相比上一次：${prev.met} 条达成，${prev.unmet} 条未达成，${prev.undecided} 条无法判定${g.state !== "empty" ? `；场景 ${g.text}` : ""}` };
      return { id: st.id, name: st.name, cells: [{ tier: "bronze", ...rows[st.id][0] }, { tier: "silver", ...rows[st.id][1] }, { tier: "gold", ...g }] };
    });
  }

  /* ---------- paradigms: a named pack of rules, checked against the roles a project declares ---------- */
  /** Roles of a declared paradigm in order, with their members; a `scheme` takes them from that set of layers. */
  function paradigmRoles(graph, ix, p) {
    const def = PARADIGMS[p.paradigm];
    if (p.roles) {
      const order = def.roles ? def.roles.filter((r) => p.roles[r.id]) : Object.keys(p.roles).map((id) => ({ id, name: id }));
      return order.map((r) => ({ id: r.id, name: r.name, members: uniq(p.roles[r.id] || []).filter((id) => ix.ent.has(id)), allow: null }));
    }
    return (graph.layers || []).filter((l) => l.scheme === p.scheme).sort(by("order"))
      .map((l) => ({ id: l.id, name: l.name, members: graph.entities.filter((e) => e.layer === l.id).map((e) => e.id), allow: Array.isArray(l.allow) ? l.allow : null }));
  }
  function paradigmContext(graph, ix, p) {
    const roles = paradigmRoles(graph, ix, p);
    const roleAt = new Map();
    roles.forEach((r, i) => r.members.forEach((id) => { if (!roleAt.has(id)) roleAt.set(id, i); }));
    // An entity acts for the nearest declared member above it, so file-level relations count for their module.
    const memberOf = (id) => {
      const seen = new Set();
      for (let e = ix.ent.get(id); e && !seen.has(e.id); e = e.parent && ix.ent.get(e.parent)) { if (roleAt.has(e.id)) return e.id; seen.add(e.id); }
      return null;
    };
    const deps = new Map();
    for (const r of relsOf(graph, ["depends"])) {
      const from = memberOf(r.from), to = memberOf(r.to);
      if (!from || !to || from === to) continue;
      const key = `${from}>${to}`, typeOnly = !!(r.attrs || {}).typeOnly;
      const old = deps.get(key);
      if (old) { old.ids.push(r.id); old.typeOnly = old.typeOnly && typeOnly; if (r.from === from && r.to === to) { old.id = r.id; old.source = r.source; } }
      else deps.set(key, { id: r.id, ids: [r.id], kind: "depends", from, to, i: roleAt.get(from), j: roleAt.get(to), typeOnly, source: r.source, origin: r.origin });
    }
    const tier = (i) => TIER[roles[i].id];
    const flows = [];
    for (const r of relsOf(graph, ["reads", "writes"])) {
      const job = memberOf(r.from), data = memberOf(r.to);
      if (!job || !data || job === data) continue;
      flows.push({ id: r.id, kind: r.kind, job, data, i: roleAt.get(job), j: roleAt.get(data), a: tier(roleAt.get(job)), b: tier(roleAt.get(data)), attrs: r.attrs || {}, source: r.source, origin: r.origin });
    }
    return { graph, ix, p, roles, roleAt, members: [...roleAt.keys()], deps: [...deps.values()], flows, nameOf: (id) => (ix.ent.get(id) || {}).name || id };
  }

  const TIER = { bronze: 0, silver: 1, gold: 2 };
  const allowedBy = (ctx, e) => { const a = ctx.roles[e.i].allow; return a ? a.includes(ctx.roles[e.j].id) : null; };
  const noDeps = (ctx) => (ctx.deps.length ? null : "成员之间没有采集到依赖关系（depends）");
  const noAllow = (ctx) => noDeps(ctx) || (ctx.roles.some((r) => r.allow) ? null : "项目没有声明每一层允许依赖哪些层（layers[].allow）");
  const depHit = (ctx, e) => ({ targets: [...e.ids, e.from, e.to], match: e.ids, text: `${ctx.nameOf(e.from)}（${ctx.roles[e.i].name}）依赖 ${ctx.nameOf(e.to)}（${ctx.roles[e.j].name}）`, source: e.source });
  const depRule = (id, name, severity, fix, pick, why) => ({
    id, name, severity, fix, absorbs: ["layer"], unit: "条依赖",
    check: (ctx) => ({ hits: ctx.deps.filter((e) => e.i !== e.j && pick(ctx, e)).map((e) => depHit(ctx, e)), checked: ctx.deps.length, unchecked: (why || noDeps)(ctx) }),
  });
  const acyclic = {
    id: "acyclic", name: "成员之间没有循环依赖", severity: "critical", absorbs: ["cycle"], unit: "个成员",
    fix: "找出环上最弱的一条依赖，改成事件、回调，或把共用的部分抽到更靠里（靠下）的一层。",
    check(ctx) {
      const edges = ctx.deps.filter((e) => !e.typeOnly);
      const hits = sccs(ctx.members, edges).map((comp) => {
        const set = new Set(comp);
        const loop = edges.filter((e) => set.has(e.from) && set.has(e.to));
        const ids = [...loop.flatMap((e) => e.ids), ...comp];
        return { targets: ids, match: ids, text: `${comp.map(ctx.nameOf).join("、")} 互相依赖成环`, source: loop[0] && loop[0].source };
      });
      return { hits, checked: ctx.members.length, unchecked: noDeps(ctx) };
    },
  };
  const flowHit = (ctx, f, tail) => ({ targets: [f.id, f.job, f.data], text: `${ctx.nameOf(f.job)}（${ctx.roles[f.i].name}）${f.kind === "reads" ? "读" : "写"} ${ctx.nameOf(f.data)}（${ctx.roles[f.j].name}）${tail}`, source: f.source });
  const noFlow = (ctx) => (ctx.flows.length ? null : "没有采集到角色之间的数据流（reads / writes 关系）");
  /** A rule over some of the data flows, judged by an attribute the collector recorded: true, false or not recorded. */
  const flowRule = (id, name, severity, fix, pick, judge, none, absent) => ({
    id, name, severity, fix, unit: "条数据流",
    check(ctx) {
      const list = ctx.flows.filter(pick);
      const hits = [];
      let pending = 0;
      for (const f of list) {
        const verdict = judge(ctx, f);
        if (verdict === null) pending++;
        else if (verdict !== true) hits.push(flowHit(ctx, f, verdict));
      }
      return { hits, checked: list.length, unchecked: noFlow(ctx) || (list.length ? (pending ? absent : null) : none) };
    },
  });
  const stateIdsOf = (ctx) => new Set(ctx.members.flatMap((m) => kids(ctx.ix, m, "state").map((s) => s.id)));
  const machinesOf = (ctx) => ctx.members.map((id) => ctx.ix.ent.get(id)).filter((e) => e.kind === "machine");
  const noMachine = (ctx) => (machinesOf(ctx).length ? null : "声明的角色里没有状态机");
  const fromDetectors = (ctx, names) => {
    const states = stateIdsOf(ctx);
    const inside = (t) => states.has(t) || states.has((/^pair:(.+?)\|/.exec(t) || [])[1]);
    return ctx.auto().filter((f) => names.includes(f.detector) && f.targets.some(inside)).map((f) => ({ targets: f.targets, text: f.title, source: f.evidence[0] }));
  };

  /** Each paradigm: the roles a project maps its parts onto, and rules that can be decided on the graph. */
  const PARADIGMS = {
    medallion: {
      name: "奖牌架构", summary: "数据分铜、银、金三层单向流动：铜层原样保存，银层校验并统一，金层只从银层取数给人看。",
      roles: [{ id: "bronze", name: "铜 · 原始采集" }, { id: "silver", name: "银 · 校验统一" }, { id: "gold", name: "金 · 给人看的结论" }],
      applies: (g) => has(g, "dataset") && (hasRel(g, "reads") || hasRel(g, "writes")),
      rules: [
        flowRule("forward", "数据只往下游流：铜 → 银 → 金", "critical", "让下游只读上游；需要改上游数据时回到上游那一步重新生成，而不是从下游写回去。",
          () => true, (ctx, f) => (f.kind === "writes" ? (f.b < f.a ? "，下游回写了上游" : true) : f.b > f.a ? "，上游读了下游的产物" : true)),
        flowRule("no-skip", "金层只从银层取数，不直接碰铜层", "critical", "让它改读银层的产物；银层缺什么就在银层补，而不是绕过去读原始数据。",
          () => true, (ctx, f) => (Math.abs(f.a - f.b) >= 2 ? "，跳过了银层" : true)),
        flowRule("gate", "进入银层的数据都先过校验", "critical", "在写入银层之前运行校验，不合格就不写。",
          (f) => f.kind === "writes" && f.b === 1, (ctx, f) => (f.attrs.validated === true ? true : f.attrs.validated === false ? "，写入前没有校验" : null),
          "没有采集到写入银层的数据流", "没有写明写入银层前是否校验（writes 关系的 attrs.validated）"),
        {
          id: "lineage", name: "银层和金层的产物都记得自己从哪来", severity: "warn", unit: "份产物", fix: "生成产物时把输入文件、版本和生成它的脚本一并写进去。",
          check(ctx) {
            const data = uniq(ctx.flows.filter((f) => f.kind === "writes" && f.b >= 1).map((f) => f.data)).map((id) => ctx.ix.ent.get(id));
            const hits = data.filter((e) => (e.attrs || {}).lineage === false).map((e) => ({ targets: [e.id], text: `${e.name} 没有记录自己由哪些输入生成`, source: e.source }));
            const pending = data.some((e) => typeof (e.attrs || {}).lineage !== "boolean");
            return { hits, checked: data.length, unchecked: noFlow(ctx) || (data.length ? (pending ? "没有写明产物是否记录了来源（产物的 attrs.lineage）" : null) : "没有采集到银层或金层的产物") };
          },
        },
        flowRule("no-drop", "银层不丢数据：上游有的每一类都接住", "critical", "让银层接住上游的每一类数据；确实不要的，明确报出来而不是悄悄丢掉。",
          (f) => f.kind === "reads" && f.a === 1 && f.b === 0,
          (ctx, f) => {
            const has = (ctx.ix.ent.get(f.data).attrs || {}).sections, took = f.attrs.sections;
            if (!Array.isArray(has) || !Array.isArray(took)) return null;
            const lost = has.filter((x) => !took.includes(x));
            return lost.length ? `，丢掉了 ${lost.join("、")}` : true;
          }, "没有采集到银层读铜层的数据流", "没有写明上游有哪几类数据、银层接了哪几类（attrs.sections）"),
        flowRule("no-overwrite", "银层不无声改写铜层的实测值", "warn", "实测值只能由采集它的那一步更新；其他来源想改时保留实测值并报出冲突。",
          (f) => f.kind === "writes" && f.b === 1, (ctx, f) => (f.attrs.overwrite === "silent" ? "，后来的输入会无声覆盖先前实测的值" : f.attrs.overwrite === "reported" || f.attrs.overwrite === "never" ? true : null),
          "没有采集到写入银层的数据流", "没有写明合并时如何处理冲突（writes 关系的 attrs.overwrite：never、reported 或 silent）"),
      ],
    },
    layered: {
      name: "分层架构", summary: "上层可以用下层，下层不知道上层；不越过中间层直接往下抓。", roles: null,
      applies: (g) => !depNeeds("module", "模块")(g),
      rules: [
        depRule("down", "只向下依赖，下层不依赖上层", "critical", "把下层需要的能力做成接口或回调，由上层传进来。", (ctx, e) => e.j < e.i && allowedBy(ctx, e) !== true),
        depRule("no-skip", "不越层：只依赖声明允许的层", "warn", "通过中间那一层间接使用，或把需要的能力作为参数传入。", (ctx, e) => e.j > e.i && allowedBy(ctx, e) === false, noAllow),
        acyclic,
      ],
    },
    onion: {
      name: "洋葱 / 六边形", summary: "业务内核在最里面，谁也不依赖；外层通过适配器接进来，依赖一律指向里面。", roles: null,
      applies: (g) => !depNeeds("class", "类")(g),
      rules: [
        depRule("core", "内核不认识任何外层", "critical", "在内核里定义接口，由外层的适配器来实现，再从外面注入。", (ctx, e) => e.i === 0 && allowedBy(ctx, e) !== true),
        depRule("inward", "依赖一律指向里面", "critical", "把方向反过来：里层定义接口，外层实现。", (ctx, e) => e.i > 0 && e.j > e.i && allowedBy(ctx, e) !== true),
        depRule("through", "外面只经适配层进来，不跳环", "warn", "让最外层只和适配层打交道，由适配层去调用里面的用例。", (ctx, e) => e.j < e.i && allowedBy(ctx, e) === false, noAllow),
        acyclic,
      ],
    },
    machine: {
      name: "状态机规范", summary: "有起点有终点，每个状态进得去出得来，每种事件都有交代，并且带着被穷举检查过的规则。",
      roles: [{ id: "machine", name: "状态机" }],
      applies: (g) => has(g, "machine"),
      rules: [
        {
          id: "ends", name: "标出了起点和终点", severity: "warn", unit: "个状态机", fix: "在初始状态上写 attrs.initial，在正常结束的状态上写 attrs.final。",
          check(ctx) {
            const hits = [];
            for (const m of machinesOf(ctx)) {
              const states = kids(ctx.ix, m.id, "state");
              if (!states.some((s) => (s.attrs || {}).initial)) hits.push({ targets: [m.id], text: `${m.name}没有标出初始状态`, source: m.source });
              if (!states.some((s) => (s.attrs || {}).final)) hits.push({ targets: [m.id], text: `${m.name}没有标出终态`, source: m.source });
            }
            return { hits, checked: machinesOf(ctx).length, unchecked: noMachine(ctx) };
          },
        },
        { id: "reach", name: "每个状态都进得去，也出得来", severity: "critical", unit: "个状态", absorbs: ["dead-state", "unreachable-state"], fix: "给卡死的状态补上离开的流转或标成终态；删掉到不了的状态，或补上进入它的流转。",
          check: (ctx) => ({ hits: fromDetectors(ctx, ["dead-state", "unreachable-state"]), checked: stateIdsOf(ctx).size, unchecked: noMachine(ctx) }) },
        { id: "total", name: "每个状态对每种事件都有交代", severity: "warn", unit: "个状态", absorbs: ["state-gap"], fix: "为每个空格写明去向，或明确标记为忽略。",
          check: (ctx) => ({ hits: fromDetectors(ctx, ["state-gap"]), checked: stateIdsOf(ctx).size, unchecked: noMachine(ctx) || (machinesOf(ctx).some((m) => kids(ctx.ix, m.id, "event").length) ? null : "没有采集到事件（event），无法判断每种事件是否都有交代") }) },
        {
          id: "ruled", name: "带着规则，且每条都得出了结论", severity: "warn", unit: "条规则", fix: "从测试断言、注释或文档里读出这块功能必须满足的规则；未检查的规则按提示补齐变量和流转数据。",
          check(ctx) {
            const hits = [];
            let n = 0;
            for (const m of machinesOf(ctx)) {
              const mine = ctx.inv().filter((r) => r.machine === m.id && !String(r.id).startsWith("type:"));
              n += mine.length;
              if (!mine.length) hits.push({ targets: [m.id], text: `${m.name}还没有任何规则`, source: m.source });
              for (const r of mine) if (r.status === "unchecked") hits.push({ targets: [r.id, m.id], text: `规则“${r.invariant.name}”未检查：${r.reason}`, source: r.invariant.source });
            }
            return { hits, checked: n, unchecked: noMachine(ctx) };
          },
        },
      ],
    },
  };

  /** Every declared paradigm with the result of each of its rules: proved, refuted (with the hits) or unchecked (with the reason). */
  function alignment(graph, opt) {
    const list = (graph.paradigms || []).filter((p) => PARADIGMS[p.paradigm]);
    if (!list.length) return [];
    const ix = index(graph);
    let auto = null, inv = null;
    return list.map((p) => {
      const def = PARADIGMS[p.paradigm];
      const ctx = paradigmContext(graph, ix, p);
      ctx.auto = () => auto || (auto = runDetectors(graph));
      ctx.inv = () => inv || (inv = checkInvariants(graph, opt));
      const empty = ctx.members.length ? null : "声明的角色里没有任何成员";
      const rules = def.rules.map((rule) => {
        const res = empty ? { hits: [], checked: 0, unchecked: empty } : rule.check(ctx);
        const status = res.hits.length ? "refuted" : res.unchecked ? "unchecked" : "proved";
        return { id: `${p.id}:${rule.id}`, rule: rule.id, name: rule.name, status, reason: status === "unchecked" ? res.unchecked : null, hits: res.hits, checked: res.checked || 0, unit: rule.unit, severity: rule.severity, absorbs: rule.absorbs || [], fix: rule.fix };
      });
      return { id: p.id, paradigm: p.paradigm, name: p.name || def.name, summary: def.summary, binding: p, roles: ctx.roles.map((r) => ({ id: r.id, name: r.name, members: r.members })), rules };
    });
  }
  /** Paradigms the project has the data for but declared no roles for: offered, never judged. */
  function openParadigms(graph) {
    const used = new Set((graph.paradigms || []).map((p) => p.paradigm));
    return Object.entries(PARADIGMS).filter(([id, def]) => !used.has(id) && def.applies(graph)).map(([id, def]) => ({ id, name: def.name }));
  }

  /** The machine and its rules as a TLA+ module, for checking larger ranges or fairness with TLC. */
  function toTLA(graph, machineId) {
    const ix = index(graph);
    const m = ix.ent.get(machineId);
    if (!m || m.kind !== "machine") throw new Error(`${machineId} 不是状态机`);
    const model = machineModel(graph, ix, m);
    if (model.problem) throw new Error(model.problem);
    const lit = (v) => exprToTla({ lit: v });
    const name = new Map(model.states.map((s) => [s.id, s.name]));
    const mod = String(machineId).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Machine";
    const names = ["state", ...model.vars.map((v) => v.name)];
    const lines = [`---- MODULE ${mod} ----`, `\\* ${m.name} — 由 Atlas 从图谱导出（${srcText(m.source)}）`, `\\* 来源图谱：${graph.meta.project}${graph.meta.commit ? ` @ ${String(graph.meta.commit).slice(0, 12)}` : ""}${(graph.meta.inputs || []).length ? `，由 ${graph.meta.inputs.map((i) => `${i.file}${i.digest ? `#${i.digest}` : ""}`).join(" + ")} 合并` : ""}`, "EXTENDS Integers", "", `VARIABLES ${names.join(", ")}`, `vars == <<${names.join(", ")}>>`, ""];
    lines.push("TypeOK ==", `  /\\ state \\in {${model.states.map((s) => lit(s.name)).join(", ")}}`, ...model.vars.map((v) => `  /\\ ${v.name} \\in {${v.values.map(lit).join(", ")}}`), "");
    lines.push("Init ==", `  /\\ state \\in {${model.initial.map((s) => lit(s.name)).join(", ")}}`, ...model.vars.map((v) => `  /\\ ${v.name} = ${lit(v.init)}`), "");
    const acts = model.trans.map((t, i) => {
      const id = `T${i + 1}`;
      const set = new Map(t.effect);
      const same = model.vars.filter((v) => !set.has(v.name)).map((v) => v.name);
      lines.push(`\\* ${name.get(t.r.from)} --${t.r.label || ""}--> ${name.get(t.r.to)}（${srcText(t.r.source)}）`, `${id} ==`, `  /\\ state = ${lit(name.get(t.r.from))}`);
      if (t.guard) lines.push(`  /\\ ${exprToTla(t.guard)}`);
      lines.push(`  /\\ state' = ${lit(name.get(t.r.to))}`, ...[...set].map(([k, tree]) => `  /\\ ${k}' = ${exprToTla(tree)}`));
      if (same.length) lines.push(`  /\\ UNCHANGED <<${same.join(", ")}>>`);
      lines.push("");
      return id;
    });
    const finals = model.states.filter((s) => (s.attrs || {}).final).map((s) => lit(s.name));
    lines.push("\\* 终态原地停留，避免 TLC 把正常结束报成死锁", `Done == state \\in {${finals.join(", ")}} /\\ UNCHANGED vars`, "", `Next == ${[...acts, "Done"].join(" \\/ ")}`, "Spec == Init /\\ [][Next]_vars /\\ WF_vars(Next)", "");
    const invs = [], props = [];
    (graph.invariants || []).filter((x) => x.scope === machineId).forEach((inv, i) => {
      let tree = null;
      try { tree = inv.expr ? parseExpr(inv.expr) : null; } catch (_) { tree = null; }
      const usable = tree ? [...exprRefs(tree)].every((r) => model.known.has(r)) : inv.kind !== "safety";
      lines.push(`\\* ${inv.name}（${srcText(inv.source)}）`);
      if (!usable) { lines.push(`\\* 未导出：${tree ? "用到了没有声明的变量" : "没有可检查的表达式"}`, ""); return; }
      const id = `${inv.kind === "safety" ? "Inv" : inv.kind === "liveness" ? "Live" : "NoStuck"}${i + 1}`;
      if (inv.kind === "safety") { lines.push(`${id} == ${exprToTla(tree)}`); invs.push(id); }
      else if (inv.kind === "liveness") { lines.push(`${id} == <>(${tree ? exprToTla(tree) : `state \\in {${finals.join(", ")}}`})`); props.push(id); }
      else { lines.push(`${id} == (state \\in {${finals.join(", ")}}) \\/ ENABLED (${acts.join(" \\/ ") || "FALSE"})`); invs.push(id); }
      lines.push("");
    });
    lines.push("\\* TLC 配置（存为同名 .cfg）：", "\\*   SPECIFICATION Spec", ...["TypeOK", ...invs].map((x) => `\\*   INVARIANT ${x}`), ...props.map((x) => `\\*   PROPERTY ${x}`), "====", "");
    return lines.join("\n");
  }

  /**
   * The same model the checker explores, driven one step at a time: what can be done now, what a step changes,
   * and which rules the current situation breaks. `ok: false` with the reason when there is nothing to run.
   */
  function simulator(graph, machineId) {
    const ix = index(graph);
    const m = ix.ent.get(machineId);
    const no = (reason) => ({ ok: false, reason });
    if (!m || m.kind !== "machine") return no("这块功能还没有可仿真的模型：需要它的状态、动作，以及动作的前提和对变量的修改");
    const model = machineModel(graph, ix, m);
    if (model.problem) return no(model.problem);
    const name = new Map(model.states.map((s) => [s.id, s.name]));
    const final = new Set(model.states.filter((s) => (s.attrs || {}).final).map((s) => s.id));
    const safety = [];
    for (const inv of graph.invariants || []) {
      if (inv.scope !== machineId || inv.kind !== "safety" || !inv.expr) continue;
      try {
        const tree = parseExpr(inv.expr);
        if ([...exprRefs(tree)].every((r) => model.known.has(r))) safety.push({ id: inv.id, name: inv.name, tree });
      } catch (_) { /* reported by the validator */ }
    }
    const start = () => ({ state: model.initial[0].id, name: name.get(model.initial[0].id), vars: Object.fromEntries(model.vars.map((x) => [x.name, x.init])), via: null, label: null });
    let past = [start()], future = [];
    const cur = () => past[past.length - 1];
    const env = (c) => ({ ...c.vars, state: c.name });
    const open = (t) => !t.guard || !!evalExpr(t.guard, env(cur()));
    const labelOf = (t) => t.r.label || ix_event(model, t.r) || name.get(t.r.to);
    const actions = () => model.trans.filter((t) => t.r.from === cur().state)
      .map((t) => ({ id: t.r.id, label: labelOf(t), to: t.r.to, toName: name.get(t.r.to), enabled: open(t), guard: (t.r.attrs || {}).guard === undefined ? null : String(t.r.attrs.guard), origin: t.r.origin }));
    return {
      ok: true, machine: m, vars: model.vars,
      inferred: model.trans.filter((t) => t.r.origin === "inferred").length,
      current: cur,
      history: () => past.slice(),
      ahead: () => future.length,
      actions,
      step(id) {
        const t = model.trans.find((x) => x.r.id === id && x.r.from === cur().state);
        if (!t) return no("当前状态下没有这个动作");
        if (!open(t)) return no(`前提不满足：${t.r.attrs.guard}`);
        const vars = { ...cur().vars };
        for (const [k, tree] of t.effect) vars[k] = evalExpr(tree, env(cur()));
        past.push({ state: t.r.to, name: name.get(t.r.to), vars, via: t.r.id, label: labelOf(t) });
        future = [];
        return { ok: true };
      },
      back() { if (past.length < 2) return false; future.push(past.pop()); return true; },
      forward() { if (!future.length) return false; past.push(future.pop()); return true; },
      reset() { past = [start()]; future = []; },
      /** Puts a recorded path (a counterexample) into the run, so it can be stepped through and continued. */
      load(path) { if (path && path.length) { past = path.map((st) => ({ ...st, vars: { ...st.vars } })); future = []; } },
      violations() {
        const c = cur();
        const out = model.vars.filter((x) => !x.values.includes(c.vars[x.name])).map((x) => ({ id: `type:${machineId}`, name: `${x.label || x.name} 超出了声明的取值范围` }));
        for (const r of safety) if (!evalExpr(r.tree, env(c))) out.push({ id: r.id, name: r.name });
        return out;
      },
      status() { const done = final.has(cur().state); return { final: done, stuck: !done && !actions().some((a) => a.enabled) }; },
    };
  }

  /** One machine with its states, events, transitions, rules and findings as a graph of its own, for a standalone prototype. */
  function machineSlice(graph, machineId) {
    const m = (graph.entities || []).find((e) => e.id === machineId && e.kind === "machine");
    if (!m) throw new Error(`${machineId} 不是状态机`);
    const entities = graph.entities.filter((e) => e.id === machineId || e.parent === machineId);
    const ids = new Set(entities.map((e) => e.id));
    const relations = graph.relations.filter((r) => ids.has(r.from) && ids.has(r.to));
    const invariants = (graph.invariants || []).filter((v) => v.scope === machineId);
    const known = new Set([...ids, ...relations.map((r) => r.id), ...invariants.map((v) => v.id)]);
    const inside = (t) => { const pair = /^pair:(.+)\|(.+)$/.exec(t); return known.has(t) || (!!pair && ids.has(pair[1]) && ids.has(pair[2])); };
    return {
      meta: { ...graph.meta, schema: SCHEMA, project: `${graph.meta.project} · ${m.name}`, solo: machineId },
      layers: [], entities, relations, traces: [], tables: [], invariants,
      paradigms: (graph.paradigms || []).filter((p) => p.paradigm === "machine" && p.roles && Object.values(p.roles).every((list) => list.every((id) => id === machineId))),
      findings: (graph.findings || []).filter((f) => f.targets.every(inside)),
    };
  }

  /* ---------- layout ---------- */
  function nodeSize(n) {
    const tw = textWidth(n.label);
    if (n.shape === "table") return { w: Math.max(170, ...((n.fields || []).map((f) => textWidth(f) + 36)), tw + 36), h: 30 + (n.fields || []).length * 22 };
    if (n.shape === "diamond") return { w: Math.max(150, tw + 84), h: 72 };
    const w = Math.max(96, tw + 34, textWidth(n.sub) * 0.9 + 30);
    return { w: Math.round(w), h: n.sub ? 52 : n.shape === "pill" ? 40 : 44 };
  }

  /**
   * Layered layout. Nodes may carry a fixed rank (bands); otherwise ranks come
   * from the longest path after breaking cycles. Edges that span several ranks
   * are routed through invisible waypoints so they bend around nodes.
   */
  function layoutLayered(nodes, edges, opt) {
    const dir = opt.dir || "TB";
    const gapMain = opt.gapMain || (dir === "TB" ? 86 : 120);
    const gapCross = opt.gapCross || (dir === "TB" ? 44 : 34);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const live = edges.filter((e) => byId.has(e.from) && byId.has(e.to) && e.from !== e.to);
    const rank = new Map();
    if (nodes.every((n) => typeof n.rank === "number")) {
      nodes.forEach((n) => rank.set(n.id, n.rank));
    } else {
      const out = new Map(nodes.map((n) => [n.id, []]));
      live.forEach((e) => out.get(e.from).push(e));
      const state = new Map();
      const back = new Set();
      const dfs = (v) => {
        state.set(v, 1);
        for (const e of out.get(v)) {
          if (state.get(e.to) === 1) back.add(e);
          else if (!state.has(e.to)) dfs(e.to);
        }
        state.set(v, 2);
      };
      const hasIn = new Set(live.map((e) => e.to));
      nodes.filter((n) => !hasIn.has(n.id)).forEach((n) => { if (!state.has(n.id)) dfs(n.id); });
      nodes.forEach((n) => { if (!state.has(n.id)) dfs(n.id); });
      const fwd = live.filter((e) => !back.has(e));
      nodes.forEach((n) => rank.set(n.id, 0));
      for (let i = 0; i < nodes.length; i++) {
        let changed = false;
        for (const e of fwd) if (rank.get(e.to) < rank.get(e.from) + 1) { rank.set(e.to, rank.get(e.from) + 1); changed = true; }
        if (!changed) break;
      }
      // Pull start nodes next to what they lead to, so a late entry point does not stretch across the diagram.
      for (const n of nodes) {
        if (fwd.some((e) => e.to === n.id)) continue;
        const next = fwd.filter((e) => e.from === n.id).map((e) => rank.get(e.to));
        if (next.length) rank.set(n.id, Math.max(rank.get(n.id), Math.min(...next) - 1));
      }
    }
    const maxRank = Math.max(0, ...rank.values());
    const rows = Array.from({ length: maxRank + 1 }, () => []);
    const item = new Map();
    for (const n of nodes) {
      const it = { id: n.id, w: dir === "TB" ? n.w : n.h, t: dir === "TB" ? n.h : n.w, rank: rank.get(n.id), near: [], pos: 0 };
      item.set(n.id, it);
      rows[it.rank].push(it);
    }
    const routes = new Map();
    for (const e of live) {
      const a = item.get(e.from), b = item.get(e.to);
      const step = b.rank > a.rank ? 1 : -1;
      let prev = a;
      const way = [];
      if (a.rank !== b.rank) {
        for (let r = a.rank + step; r !== b.rank; r += step) {
          const d = { id: `${e.id}~${r}`, w: 14, t: 0, rank: r, near: [], pos: 0, dummy: true };
          rows[r].push(d);
          way.push(d);
          prev.near.push(d); d.near.push(prev);
          prev = d;
        }
        prev.near.push(b); b.near.push(prev);
      }
      routes.set(e.id, way);
    }
    const order = (row) => row.forEach((it, i) => (it.ord = i));
    rows.forEach(order);
    const bary = (it, r) => {
      const ns = it.near.filter((x) => x.rank === r);
      return ns.length ? ns.reduce((s, x) => s + x.ord, 0) / ns.length : it.ord;
    };
    for (let sweep = 0; sweep < 6; sweep++) {
      const down = sweep % 2 === 0;
      for (let k = 1; k <= maxRank; k++) {
        const r = down ? k : maxRank - k;
        const ref = down ? r - 1 : r + 1;
        rows[r].forEach((it) => (it.b = bary(it, ref)));
        rows[r].sort((a, b) => a.b - b.b || a.ord - b.ord);
        order(rows[r]);
      }
    }
    // Closest positions to the wanted ones that keep the order and the minimum gaps (pool adjacent violators).
    const place = (row, want) => {
      let offset = 0;
      const blocks = [];
      row.forEach((it, i) => {
        if (i > 0) offset += row[i - 1].w / 2 + gapCross + it.w / 2;
        it.off = offset;
        blocks.push({ sum: want(it) - offset, n: 1, items: [it] });
        while (blocks.length > 1 && blocks[blocks.length - 2].sum / blocks[blocks.length - 2].n > blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n) {
          const last = blocks.pop(), prev = blocks[blocks.length - 1];
          prev.sum += last.sum; prev.n += last.n; prev.items.push(...last.items);
        }
      });
      for (const b of blocks) for (const it of b.items) it.pos = b.sum / b.n + it.off;
    };
    rows.forEach((row) => { let x = 0; row.forEach((it) => { it.pos = x + it.w / 2; x += it.w + gapCross; }); const mid = x / 2; row.forEach((it) => (it.pos -= mid)); });
    for (let pass = 0; pass < 8; pass++) {
      const down = pass % 2 === 0;
      for (let k = 1; k <= maxRank; k++) {
        const r = down ? k : maxRank - k;
        const ref = down ? r - 1 : r + 1;
        place(rows[r], (it) => {
          const ns = it.near.filter((x) => x.rank === ref);
          return ns.length ? ns.reduce((s, x) => s + x.pos, 0) / ns.length : it.pos;
        });
      }
    }
    const thick = rows.map((row) => Math.max(0, ...row.map((it) => it.t)));
    const mainAt = [];
    let m = 0;
    thick.forEach((t, r) => { mainAt[r] = m + t / 2; m += t + gapMain; });
    const minPos = Math.min(...[...item.values()].map((it) => it.pos - it.w / 2), ...rows.flat().map((it) => it.pos - it.w / 2));
    const maxPos = Math.max(...rows.flat().map((it) => it.pos + it.w / 2));
    const padX = opt.padX === undefined ? 40 : opt.padX, padY = opt.padY === undefined ? 40 : opt.padY;
    const xy = (it) => (dir === "TB" ? { x: Math.round(it.pos - minPos + padX), y: Math.round(mainAt[it.rank] + padY) } : { x: Math.round(mainAt[it.rank] + padX), y: Math.round(it.pos - minPos + padY) });
    const pos = new Map();
    for (const n of nodes) pos.set(n.id, xy(item.get(n.id)));
    const points = new Map();
    for (const [id, way] of routes) points.set(id, way.map(xy));
    const cross = maxPos - minPos, main = m - gapMain;
    return {
      pos, points, rank,
      width: Math.round((dir === "TB" ? cross : main) + padX * 2),
      height: Math.round((dir === "TB" ? main : cross) + padY * 2),
      bandAt: (r) => ({ at: mainAt[r] + padY - thick[r] / 2, size: thick[r] }),
    };
  }

  /** Concentric rings: ring 0 is the centre. Nodes sit near the angle of their neighbours. */
  function layoutRings(nodes, edges, opt) {
    const rings = [];
    nodes.forEach((n) => { (rings[n.ring] = rings[n.ring] || []).push(n); });
    const inner = opt.inner || 105, step = opt.step || 100;
    const outerR = (i) => inner + i * step;
    const nodeR = (i, count) => (i === 0 ? (count === 1 ? 0 : inner * 0.5) : outerR(i) - step / 2);
    const angle = new Map();
    const near = new Map(nodes.map((n) => [n.id, []]));
    for (const e of edges) if (near.has(e.from) && near.has(e.to)) { near.get(e.from).push(e.to); near.get(e.to).push(e.from); }
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i] || [];
      const r = nodeR(i, ring.length);
      const want = ring.map((n, k) => {
        const placed = near.get(n.id).filter((id) => angle.has(id));
        if (!placed.length) return { n, a: null, k };
        const sx = placed.reduce((s, id) => s + Math.cos(angle.get(id)), 0), sy = placed.reduce((s, id) => s + Math.sin(angle.get(id)), 0);
        return { n, a: Math.atan2(sy, sx), k };
      });
      const free = want.filter((w) => w.a === null);
      free.forEach((w, k) => (w.a = Math.PI + ((k + 0.5) / free.length) * 2 * Math.PI));
      const TAU = 2 * Math.PI;
      want.forEach((w) => (w.a = ((w.a % TAU) + TAU) % TAU));
      want.sort((a, b) => a.a - b.a);
      // Spread the ring evenly, keeping the neighbour order and rotating the slots to fit the wanted angles.
      const stepA = TAU / want.length;
      const base = Math.atan2(want.reduce((s2, w, k) => s2 + Math.sin(w.a - k * stepA), 0), want.reduce((s2, w, k) => s2 + Math.cos(w.a - k * stepA), 0));
      want.forEach((w, k) => {
        const slot = base + k * stepA;
        const diff = Math.atan2(Math.sin(w.a - slot), Math.cos(w.a - slot));
        w.a = slot + diff * 0.3;
      });
      if (r > 0) {
        for (let iter = 0; iter < 60; iter++) {
          for (let k = 0; k < want.length; k++) {
            const a = want[k], b = want[(k + 1) % want.length];
            if (a === b) continue;
            const need = (a.n.w / 2 + b.n.w / 2 + 22) / r;
            let gap = b.a - a.a;
            if (k === want.length - 1) gap += TAU;
            if (gap < need) { const push = (need - gap) / 2; a.a -= push; b.a += push; }
          }
        }
      }
      want.forEach((w) => angle.set(w.n.id, w.a));
    }
    const R = outerR(rings.length - 1) + 30;
    const pos = new Map();
    nodes.forEach((n) => {
      const r = nodeR(n.ring, (rings[n.ring] || []).length), a = angle.get(n.id);
      pos.set(n.id, { x: Math.round(R + r * Math.cos(a)), y: Math.round(R + r * Math.sin(a)) });
    });
    return { pos, width: R * 2, height: R * 2, rings: rings.map((_, i) => ({ cx: R, cy: R, r: outerR(i) })) };
  }

  function squarify(items, x, y, w, h) {
    const out = [];
    const total = items.reduce((s, i) => s + i.value, 0);
    if (!total || w <= 0 || h <= 0) return out;
    let rest = [...items].sort((a, b) => b.value - a.value);
    let area = w * h;
    const scale = area / total;
    while (rest.length) {
      const short = Math.min(w, h);
      let row = [], best = Infinity;
      for (let i = 0; i < rest.length; i++) {
        const trial = rest.slice(0, i + 1);
        const sum = trial.reduce((s, t) => s + t.value * scale, 0);
        const side = sum / short;
        const worst = Math.max(...trial.map((t) => { const len = (t.value * scale) / side; return Math.max(side / len, len / side); }));
        if (worst > best) break;
        best = worst; row = trial;
      }
      const sum = row.reduce((s, t) => s + t.value * scale, 0);
      const side = sum / short;
      let off = 0;
      for (const t of row) {
        const len = (t.value * scale) / side;
        out.push(w >= h ? { item: t, x, y: y + off, w: side, h: len } : { item: t, x: x + off, y, w: len, h: side });
        off += len;
      }
      if (w >= h) { x += side; w -= side; } else { y += side; h -= side; }
      rest = rest.slice(row.length);
    }
    return out;
  }

  /* ---------- projection ---------- */
  const shapeOf = (e) => {
    if (e.kind === "state" || e.kind === "class") return "pill";
    if (e.kind === "step") { const t = (e.attrs || {}).type; return t === "decision" ? "diamond" : t === "start" || t === "end" ? "pill" : "box"; }
    return "box";
  };
  const toNode = (e) => {
    const n = { id: e.id, label: e.name, shape: shapeOf(e) };
    if (e.note) n.sub = e.note;
    if ((e.attrs || {}).missing || e.origin === "inferred") n.ghost = true;
    Object.assign(n, nodeSize(n));
    return n;
  };
  const toEdge = (r) => {
    const e = { id: r.id, from: r.from, to: r.to };
    if (r.label) e.label = r.label;
    if (r.origin === "inferred") e.dashed = true;
    if (r.ids) e.ids = r.ids;
    return e;
  };
  function finishGraph(nodes, edges, lay, extra) {
    const pair = new Set(edges.map((e) => `${e.from}>${e.to}`));
    nodes.forEach((n) => Object.assign(n, lay.pos.get(n.id)));
    edges.forEach((e) => {
      const pts = lay.points && lay.points.get(e.id);
      if (pts && pts.length) e.points = pts;
      else if (pair.has(`${e.to}>${e.from}`) && !e.plain) e.curve = -26;
      else if (lay.rank && lay.rank.get(e.from) === lay.rank.get(e.to)) {
        const a = lay.pos.get(e.from), b = lay.pos.get(e.to);
        const between = nodes.some((n) => n.id !== e.from && n.id !== e.to && lay.rank.get(n.id) === lay.rank.get(e.from) && (n.x - a.x) * (n.x - b.x) < 0 && (n.y - a.y) * (n.y - b.y) <= 0);
        if (between) e.curve = 46 + Math.hypot(b.x - a.x, b.y - a.y) * 0.08;
      }
    });
    return { kind: "graph", width: lay.width, height: lay.height, nodes, edges, ...extra };
  }

  function projectGraph(graph, ix, r, scope) {
    let ents = ofKind(graph, r.nodes);
    if (scope) ents = ents.filter((e) => e.parent === scope);
    let nodes, edges;
    if (r.lift) {
      nodes = ents.map((e) => { const n = { id: e.id, label: e.name, shape: "table", fields: kids(ix, e.id, r.lift).map((c) => c.name) }; return Object.assign(n, nodeSize(n)); });
      const up = (id) => { const e = ix.ent.get(id); return e && e.kind === r.lift ? e.parent : id; };
      edges = relsOf(graph, r.edges).map((x) => ({ id: x.id, from: up(x.from), to: up(x.to), label: x.label || (ix.ent.get(x.from) || {}).name }));
    } else {
      nodes = ents.map(toNode);
      edges = relsOf(graph, r.edges).map(toEdge);
    }
    const ids = new Set(nodes.map((n) => n.id));
    // Parallel relations between the same two nodes are drawn as one edge with joined labels.
    const merged = new Map();
    for (const e of edges.filter((x) => ids.has(x.from) && ids.has(x.to) && x.from !== x.to)) {
      const first = merged.get(`${e.from}>${e.to}`);
      if (!first) merged.set(`${e.from}>${e.to}`, e);
      else {
        if (e.label && !String(first.label || "").split(" / ").includes(e.label)) first.label = first.label ? `${first.label} / ${e.label}` : e.label;
        if (first.ids || e.ids) first.ids = uniq([...(first.ids || [first.id]), ...(e.ids || [e.id])]);
      }
    }
    edges = [...merged.values()];
    const extra = {};

    if (r.layout === "circle") {
      // Undirected relations: put everything on one circle, neighbours in the same folder side by side.
      nodes.sort((a, b) => (a.label < b.label ? -1 : 1));
      const R = Math.max(220, (nodes.reduce((sum, n) => sum + n.w + 20, 0) / (2 * Math.PI)));
      const pad = 40 + Math.max(...nodes.map((n) => n.w)) / 2;
      const pos = new Map(nodes.map((n, i) => { const a = (i / nodes.length) * 2 * Math.PI - Math.PI / 2; return [n.id, { x: Math.round(R + pad + R * Math.cos(a)), y: Math.round(R + 60 + R * Math.sin(a)) }]; }));
      edges.forEach((e) => { e.plain = true; delete e.label; });
      return finishGraph(nodes, edges, { pos, width: Math.round((R + pad) * 2), height: Math.round(R * 2 + 120) }, extra);
    }

    if (r.layout === "rings" || r.layout === "blast") {
      let labels = [];
      if (r.layout === "rings") {
        const used = uniq(ents.map((e) => e.layer).filter(Boolean)).map((id) => ix.layer.get(id)).sort(by("order"));
        nodes.forEach((n) => (n.ring = Math.max(0, used.findIndex((l) => l.id === ix.ent.get(n.id).layer))));
        labels = used.map((l) => l.name);
      } else if (r.layout === "blast") {
        const score = (id) => dependents(id, edges).size;
        const centre = [...nodes].sort((a, b) => ((ix.ent.get(b.id).attrs || {}).replicas === 1) - ((ix.ent.get(a.id).attrs || {}).replicas === 1) || score(b.id) - score(a.id))[0];
        const dist = dependents(centre.id, edges);
        const safe = nodes.some((n) => n.id !== centre.id && !dist.has(n.id));
        nodes.forEach((n) => (n.ring = n.id === centre.id ? 0 : dist.has(n.id) ? Math.min(2, dist.get(n.id)) : 3));
        labels = ["", "直接受影响", "间接受影响", "不受影响"].slice(0, safe ? 4 : 1 + Math.max(...nodes.map((n) => n.ring)));
        extra.centre = centre.id;
      }
      const count = Math.max(...nodes.map((n) => n.ring)) + 1;
      const opt = { inner: r.layout === "blast" ? 120 : 105, step: Math.max(100, 46 * Math.ceil(Math.max(...Array.from({ length: count }, (_, i) => nodes.filter((n) => n.ring === i).length)) / 3)) };
      const lay = layoutRings(nodes, edges, opt);
      const rings = lay.rings.map((g, i) => ({ ...g, label: labels[i] || "" })).reverse();
      return finishGraph(nodes, edges, lay, { ...extra, rings });
    }

    if (r.group === "layer" && ents.some((e) => e.layer)) {
      const used = uniq(ents.map((e) => e.layer).filter(Boolean)).map((id) => ix.layer.get(id)).sort(by("order"));
      nodes.forEach((n) => { const k = used.findIndex((l) => l.id === ix.ent.get(n.id).layer); n.rank = k < 0 ? used.length : k; });
      const lay = layoutLayered(nodes, edges, { dir: "TB", gapMain: 76, padX: 110, padY: 46 });
      const bands = used.map((l, i) => { const b = lay.bandAt(i); return { label: l.name, y: b.at - 28, h: b.size + 56 }; });
      if (nodes.some((n) => n.rank === used.length)) { const b = lay.bandAt(used.length); bands.push({ label: "未分层", y: b.at - 28, h: b.size + 56 }); }
      nodes.forEach((n) => delete n.rank);
      return finishGraph(nodes, edges, lay, { ...extra, bands });
    }
    const lay = layoutLayered(nodes, edges, { dir: r.layout === "layered-lr" ? "LR" : "TB" });
    return finishGraph(nodes, edges, lay, extra);
  }

  function projectMatrix(graph, ix, r) {
    const ents = ofKind(graph, r.nodes).slice().sort((a, b) => {
      const la = ix.layer.get(a.layer), lb = ix.layer.get(b.layer);
      return (lb ? lb.order : -1) - (la ? la.order : -1);
    });
    const at = new Map(ents.map((e, i) => [e.id, i]));
    const cells = {};
    for (const x of relsOf(graph, r.edges)) if (at.has(x.from) && at.has(x.to)) cells[`${at.get(x.from)}:${at.get(x.to)}`] = { id: x.id, text: "●", tone: "on" };
    const heads = ents.map((e) => ({ id: e.id, label: e.name }));
    // Past a dozen or so columns, switch to small square cells with slanted column labels.
    const compact = heads.length > 14;
    const cellW = compact ? 30 : Math.max(72, ...heads.map((h) => textWidth(h.label) + 14));
    return { kind: "grid", rowTitle: "谁依赖", colTitle: "被依赖", rows: heads, cols: heads, cells, cellW, diagonal: true, inherit: false, ...(compact ? { compact: true } : {}) };
  }

  function projectCross(graph, ix, r, scope) {
    const pick = (kinds) => ofKind(graph, kinds).filter((e) => !scope || e.parent === scope);
    const rows = pick(r.rows), cols = pick(r.cols);
    const rAt = new Map(rows.map((e, i) => [e.id, i])), cAt = new Map(cols.map((e, i) => [e.id, i]));
    const cells = {};
    for (const x of relsOf(graph, [r.cell])) {
      const ev = r.via ? (x.attrs || {})[r.via] : x.to;
      if (!rAt.has(x.from) || !cAt.has(ev)) continue;
      cells[`${rAt.get(x.from)}:${cAt.get(ev)}`] = { id: x.id, text: r.via ? `→ ${(ix.ent.get(x.to) || {}).name || x.to}` : "✓", tone: "on" };
    }
    if (r.ignore) for (const x of relsOf(graph, [r.ignore])) if (rAt.has(x.from) && cAt.has(x.to)) cells[`${rAt.get(x.from)}:${cAt.get(x.to)}`] = { id: x.id, text: "忽略", tone: "mute" };
    const texts = [...cols.map((c) => c.name), ...Object.values(cells).map((c) => c.text)];
    return {
      kind: "grid", rowTitle: r.rowTitle, colTitle: r.colTitle, rows: rows.map((e) => ({ id: e.id, label: e.name })), cols: cols.map((e) => ({ id: e.id, label: e.name })),
      cells, cellW: Math.max(84, ...texts.map((t) => textWidth(t) + 22)), emptyText: r.ignore ? "?" : "", inherit: true,
    };
  }

  function projectRules(graph, ix, r, scope) {
    const t = ix.table.get(scope);
    const conds = t.conditions;
    const gaps = tableGaps(t);
    const rows = [...t.rules.map((x) => ({ id: x.id, label: x.name || x.id, when: x.when, then: x.then })), ...gaps.map((g) => ({ id: g.id, label: "缺口", when: g.when, then: undefined }))];
    const cols = [...conds.map((c) => ({ id: `${t.id}/${c.id}`, label: c.name })), { id: `${t.id}/then`, label: `→ ${t.outcome || "结果"}` }];
    const cells = {};
    rows.forEach((row, i) => {
      conds.forEach((c, j) => { cells[`${i}:${j}`] = row.when[c.id] === undefined ? { text: "任意", tone: "mute" } : { text: String(row.when[c.id]), tone: "on" }; });
      if (row.then !== undefined) cells[`${i}:${conds.length}`] = { text: String(row.then), tone: "on" };
    });
    return { kind: "grid", rowTitle: "规则", colTitle: "条件", rows: rows.map(({ id, label }) => ({ id, label })), cols, cells, cellW: Math.max(100, ...cols.map((c) => textWidth(c.label) + 26)), emptyText: "?", inherit: true };
  }

  function projectTrace(graph, ix, r, scope) {
    const t = (graph.traces || []).find((x) => x.id === scope);
    const note = t.measured ? null : "估计值，非实测";
    if (r.view === "sequence") {
      const actors = uniq(t.steps.flatMap((s) => [s.from, s.to])).map((id) => ({ id, label: (ix.ent.get(id) || {}).name || id }));
      return { kind: "sequence", actors, messages: t.steps.map((s) => ({ id: s.id, from: s.from, to: s.to, label: s.label, ...(s.reply ? { dashed: true } : {}) })), note };
    }
    const depth = (s) => { let d = 0, p = s; while (p.parent) { p = ix.step.get(p.parent); d++; } return d; };
    const ordered = [];
    const walk = (parent) => t.steps.filter((s) => (s.parent || null) === parent).sort((a, b) => a.start - b.start).forEach((s) => { ordered.push(s); walk(s.id); });
    walk(null);
    const total = Math.max(...t.steps.map((s) => s.start + s.dur));
    const unit = t.unit || "ms";
    if (r.view === "flame") return { kind: "flame", unit, total, frames: t.steps.map((s) => ({ id: s.id, label: s.label, depth: depth(s), start: (s.start / total) * 100, width: (s.dur / total) * 100, dur: s.dur })), note };
    return { kind: "waterfall", unit, total, spans: ordered.map((s) => ({ id: s.id, label: s.label, depth: depth(s), start: s.start, dur: s.dur })), note };
  }

  function projectScatter(graph, ix, r) {
    const ents = ofKind(graph, r.nodes).filter((e) => e.metrics && e.metrics[r.x] > 0 && e.metrics[r.y] > 0);
    const mx = Math.max(...ents.map((e) => e.metrics[r.x])), my = Math.max(...ents.map((e) => e.metrics[r.y]));
    const ms = Math.max(1, ...ents.map((e) => e.metrics[r.size] || 0));
    const top = [...ents].sort((a, b) => b.metrics[r.x] / mx + b.metrics[r.y] / my - (a.metrics[r.x] / mx + a.metrics[r.y] / my)).slice(0, 9).map((e) => e.id);
    return {
      kind: "scatter", xLabel: `${r.xLabel}（最大 ${mx}）→`, yLabel: `${r.yLabel}（最大 ${my}）→`, dangerLabel: r.dangerLabel || "",
      points: ents.map((e) => ({ id: e.id, label: e.name, x: (e.metrics[r.x] / mx) * 96 + 2, y: (e.metrics[r.y] / my) * 94 + 3, r: Math.round(5 + 21 * Math.sqrt((e.metrics[r.size] || 0) / ms)), quiet: ents.length > 14 && !top.includes(e.id) })),
    };
  }

  function projectTreemap(graph, ix, r) {
    const ents = ofKind(graph, r.nodes).filter((e) => e.metrics && e.metrics[r.size] > 0);
    const groups = new Map();
    for (const e of ents) { const k = e.parent || ""; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
    const W = 1160, H = 680, tiles = [], frames = [];
    const outer = squarify([...groups].map(([id, list]) => ({ id, value: list.reduce((s, e) => s + e.metrics[r.size], 0), list })), 0, 0, W, H);
    for (const g of outer) {
      const name = g.item.id ? (ix.ent.get(g.item.id) || {}).name || g.item.id : "";
      const head = name && g.h > 40 ? 20 : 0;
      frames.push({ id: g.item.id || "root", label: head ? name : "", x: g.x, y: g.y, w: g.w, h: g.h });
      for (const c of squarify(g.item.list.map((e) => ({ id: e.id, value: e.metrics[r.size], e })), g.x + 3, g.y + head + 3, g.w - 6, g.h - head - 6)) {
        tiles.push({ id: c.item.id, label: c.item.e.name, value: c.item.value, x: c.x, y: c.y, w: c.w, h: c.h });
      }
    }
    return { kind: "treemap", width: W, height: H, frames, tiles, unit: r.unit || "" };
  }

  const need = (ok, text) => (ok ? null : text);
  const has = (graph, kind) => (graph.entities || []).some((e) => e.kind === kind);
  const hasRel = (graph, kind) => (graph.relations || []).some((r) => r.kind === kind);
  const metric = (graph, kind, key) => (graph.entities || []).filter((e) => e.kind === kind && e.metrics && e.metrics[key] > 0).length;
  const scopeBy = (kind) => (graph) => ofKind(graph, [kind]).map((e) => ({ id: e.id, name: e.name }));
  const traceScope = (kind) => (graph) => (graph.traces || []).filter((t) => t.kind === kind).map((t) => ({ id: t.id, name: t.name }));
  const depNeeds = (kind, word) => (g) => need(ofKind(g, [kind]).length >= 2 && relsOf(g, ["depends"]).some((r) => g.entities.some((e) => e.id === r.from && e.kind === kind)), `${word}实体（${kind}）和它们之间的 depends 关系`);

  /** One recipe per diagram: which entities and relations to take and how to lay them out. */
  const RECIPES = {
    "dep-graph": { name: "依赖图", view: "graph", nodes: ["module"], edges: ["depends"], layout: "layered", group: "layer", needs: depNeeds("module", "模块") },
    "dep-matrix": { name: "依赖矩阵", view: "matrix", nodes: ["module"], edges: ["depends"], needs: depNeeds("module", "模块") },
    onion: { name: "同心环图", view: "graph", nodes: ["class"], edges: ["depends"], layout: "rings", needs: (g) => depNeeds("class", "类")(g) || need(ofKind(g, ["class"]).some((e) => e.layer), "类所属的同心环分层（layer）") },
    "a-services": { name: "服务拓扑图", view: "graph", nodes: ["service"], edges: ["depends"], layout: "layered", needs: depNeeds("service", "服务") },
    "a-size": { name: "树图（代码量）", view: "treemap", nodes: ["file"], size: "loc", unit: "行", needs: (g) => need(metric(g, "file", "loc") >= 3, "文件实体（file）和它们的代码行数 metrics.loc") },
    "state-graph": { name: "状态流转图", view: "graph", scope: scopeBy("machine"), nodes: ["state"], edges: ["transition"], layout: "layered-lr", needs: (g) => need(has(g, "machine") && hasRel(g, "transition"), "状态机（machine）、状态（state）和流转（transition）") },
    "state-matrix": { name: "状态 × 事件矩阵", view: "cross", scope: scopeBy("machine"), rows: ["state"], cols: ["event"], cell: "transition", via: "event", ignore: "ignores", rowTitle: "当前状态", colTitle: "发生事件", needs: (g) => need(has(g, "machine") && has(g, "event") && hasRel(g, "transition"), "状态机的事件（event）以及带 attrs.event 的流转") },
    flow: { name: "分支流程图", view: "graph", scope: (g) => ofKind(g, ["function"]).filter((f) => g.entities.some((e) => e.kind === "step" && e.parent === f.id)).map((e) => ({ id: e.id, name: e.name })), nodes: ["step"], edges: ["flow"], layout: "layered", needs: (g) => need(has(g, "step") && hasRel(g, "flow"), "函数内的步骤（step）和分支流向（flow）") },
    decision: { name: "决策表", view: "rules", scope: (g) => (g.tables || []).map((t) => ({ id: t.id, name: t.name })), needs: (g) => need((g.tables || []).length > 0, "规则表（tables）") },
    sequence: { name: "时序图", view: "sequence", scope: traceScope("interaction"), needs: (g) => need(traceScope("interaction")(g).length > 0, "interaction 类型的轨迹（谁向谁发了什么）") },
    waterfall: { name: "调用瀑布图", view: "waterfall", scope: traceScope("request"), needs: (g) => need(traceScope("request")(g).length > 0, "request 类型的轨迹（带 start 和 dur 的步骤）") },
    flame: { name: "火焰图", view: "flame", scope: traceScope("profile"), needs: (g) => need(traceScope("profile")(g).length > 0, "profile 类型的轨迹（CPU 采样或调用栈耗时）") },
    erd: { name: "表关系图", view: "graph", nodes: ["table"], edges: ["references"], lift: "column", layout: "layered-lr", needs: (g) => need(has(g, "table"), "数据表（table）和字段（column）") },
    blast: { name: "爆炸半径图", view: "graph", nodes: ["service"], edges: ["depends"], layout: "blast", needs: depNeeds("service", "服务") },
    permission: { name: "角色 × 资源矩阵", view: "cross", rows: ["role"], cols: ["action"], cell: "grants", rowTitle: "角色", colTitle: "能做什么", needs: (g) => need(has(g, "role") && has(g, "action") && hasRel(g, "grants"), "角色（role）、操作（action）和授权（grants）") },
    hotspot: { name: "改动频率 × 复杂度散点", view: "scatter", nodes: ["file"], x: "churn", y: "complexity", size: "loc", xLabel: "改动次数", yLabel: "复杂度", dangerLabel: "高危区：又乱又常改", needs: (g) => need(metric(g, "file", "churn") >= 5 && metric(g, "file", "complexity") >= 5, "文件的改动次数 metrics.churn 和复杂度 metrics.complexity") },
    "f-cochange": { name: "共同修改弦图", view: "graph", nodes: ["file"], edges: ["cochange"], layout: "circle", connectedOnly: true, needs: (g) => need(hasRel(g, "cochange"), "文件之间的一起修改关系（cochange）") },
    routes: { name: "路由地图", view: "graph", nodes: ["route"], edges: ["navigates"], layout: "layered", needs: (g) => need(has(g, "route"), "页面路由（route）和页面间跳转（navigates）") },
  };

  function available(graph, cellId) {
    const r = RECIPES[cellId];
    if (!r) return { state: "none" };
    const missing = r.needs(graph);
    return missing ? { state: "missing", missing } : { state: "ready" };
  }
  function scopes(graph, cellId) {
    const r = RECIPES[cellId];
    return r && r.scope ? r.scope(graph) : [];
  }

  function run(graph, r, scope) {
    const ix = index(graph);
    if (r.connectedOnly) {
      const linked = new Set(relsOf(graph, r.edges).flatMap((x) => [x.from, x.to]));
      graph = { ...graph, entities: graph.entities.filter((e) => !r.nodes.includes(e.kind) || linked.has(e.id)) };
    }
    switch (r.view) {
      case "graph": return projectGraph(graph, ix, r, scope);
      case "matrix": return projectMatrix(graph, ix, r);
      case "cross": return projectCross(graph, ix, r, scope);
      case "rules": return projectRules(graph, ix, r, scope);
      case "scatter": return projectScatter(graph, ix, r);
      case "treemap": return projectTreemap(graph, ix, r);
      default: return projectTrace(graph, ix, r, scope);
    }
  }
  function project(graph, cellId, scope) {
    const r = RECIPES[cellId];
    const list = scopes(graph, cellId);
    return run(graph, r, r.scope ? scope || (list[0] || {}).id : undefined);
  }

  /** Ids a diagram draws, so findings can be matched to the diagrams that show them. */
  function elementIds(d) {
    const ids = new Set();
    if (d.kind === "graph") { d.nodes.forEach((n) => ids.add(n.id)); d.edges.forEach((e) => (e.ids || [e.id]).forEach((id) => ids.add(id))); }
    else if (d.kind === "grid") {
      d.rows.forEach((row, i) => { if (d.inherit) ids.add(row.id); d.cols.forEach((col, j) => { const c = d.cells[`${i}:${j}`]; ids.add(c && c.id ? c.id : pairId(row.id, col.id)); }); });
    } else if (d.kind === "sequence") d.messages.forEach((m) => ids.add(m.id));
    else if (d.kind === "waterfall") d.spans.forEach((s) => ids.add(s.id));
    else if (d.kind === "flame") d.frames.forEach((s) => ids.add(s.id));
    else if (d.kind === "scatter") d.points.forEach((s) => ids.add(s.id));
    else if (d.kind === "treemap") d.tiles.forEach((s) => ids.add(s.id));
    return ids;
  }

  function kindsIn(graph) {
    const count = (list, key) => { const m = new Map(); for (const x of list || []) m.set(x[key], (m.get(x[key]) || 0) + 1); return [...m].map(([kind, n]) => ({ kind, n })).sort((a, b) => b.n - a.n); };
    return { entities: count(graph.entities, "kind"), relations: count(graph.relations, "kind") };
  }

  /* Object browsing: the directory and all views derive from the same graph. */
  const KIND_NAMES = { domain: "领域", module: "模块", file: "文件", class: "类", function: "函数", step: "步骤", service: "服务", table: "数据表", column: "字段", machine: "状态机", state: "状态", event: "事件", participant: "参与方", role: "角色", action: "操作", route: "页面", interaction: "调用轨迹", request: "请求轨迹", profile: "采样轨迹", rules: "规则表", invariant: "规则", paradigm: "范式", dataset: "数据产物", package: "库" };
  function objectScope(graph, id) {
    const ids = new Set(id ? [id] : graph.entities.map((e) => e.id));
    if (!id) return ids;
    const { down } = holders(graph);
    const queue = [id];
    while (queue.length) for (const c of down.get(queue.shift()) || []) if (!ids.has(c)) { ids.add(c); queue.push(c); }
    return ids;
  }
  function directory(graph) {
    const items = graph.entities.map((e) => ({ ...e, category: "entity" }));
    items.push(...(graph.traces || []).map((t) => ({ ...t, category: "trace" })));
    items.push(...(graph.tables || []).map((t) => ({ ...t, kind: "rules", category: "rules" })));
    items.push(...(graph.invariants || []).map((v) => ({ ...v, rule: v.kind, kind: "invariant", category: "invariant", parent: v.scope })));
    items.push(...(graph.paradigms || []).filter((p) => PARADIGMS[p.paradigm]).map((p) => ({ ...p, name: p.name || PARADIGMS[p.paradigm].name, kind: "paradigm", category: "paradigm" })));
    const groups = new Map();
    for (const item of items) { if (!groups.has(item.kind)) groups.set(item.kind, []); groups.get(item.kind).push(item); }
    return { items, groups: [...groups].map(([kind, list]) => ({ kind, name: KIND_NAMES[kind] || kind, items: list })) };
  }
  /** A paradigm declared on exactly one machine is looked at on that machine's own diagram. */
  function soleMachine(graph, p) {
    const ids = p.paradigm === "machine" && p.roles ? uniq(Object.values(p.roles).flat()) : [];
    return ids.length === 1 && graph.entities.some((e) => e.id === ids[0] && e.kind === "machine" && graph.entities.some((s) => s.parent === e.id && s.kind === "state")) ? ids[0] : null;
  }
  /** The members of a paradigm in one band per role, with the dependencies and data flows between them. */
  function paradigmDiagram(graph, p) {
    const ix = index(graph);
    const ctx = paradigmContext(graph, ix, p);
    const kinds = uniq(ctx.members.map((id) => ix.ent.get(id).kind));
    const sub = {
      layers: ctx.roles.map((r, i) => ({ id: `role:${i}`, name: r.name, scheme: "role", order: i })),
      entities: ctx.members.map((id) => { const e = ix.ent.get(id); const copy = { ...e, layer: `role:${ctx.roleAt.get(id)}` }; delete copy.parent; if (kinds.length > 1) copy.note = KIND_NAMES[e.kind] || e.kind; else delete copy.note; return copy; }),
      // Reads are drawn in the direction the data moves: from the dataset to the job that reads it.
      relations: [
        ...ctx.deps.map((e) => ({ id: e.id, ids: e.ids, kind: "link", from: e.from, to: e.to, origin: e.origin })),
        ...ctx.flows.map((f) => ({ id: f.id, kind: "link", from: f.kind === "reads" ? f.data : f.job, to: f.kind === "reads" ? f.job : f.data, label: f.kind === "reads" ? "读" : "写", origin: f.origin })),
      ],
    };
    const diagram = projectGraph(sub, index(sub), { nodes: kinds, edges: ["link"], layout: "layered", group: "layer" });
    if (!sub.entities.length) diagram.note = "声明的角色里没有任何成员";
    else if (!sub.relations.length) diagram.note = "成员之间没有采集到关系";
    return diagram;
  }
  function objectViews(graph, id) {
    const item = directory(graph).items.find((e) => e.id === id);
    if (item && item.category === "invariant") return objectViews(graph, item.scope).slice(0, 1);
    if (item && item.category === "paradigm") { const one = soleMachine(graph, item); return one ? objectViews(graph, one).slice(0, 1) : [{ id: "roles", name: "按角色分层" }]; }
    if (item && item.category === "trace") return [{ id: item.kind === "interaction" ? "sequence" : item.kind === "request" ? "waterfall" : "flame", name: item.kind === "interaction" ? "调用往来" : item.kind === "request" ? "请求耗时" : "采样耗时" }];
    if (item && item.category === "rules") return [{ id: "decision", name: "规则" }];
    if (item && item.kind === "machine" && graph.entities.some((e) => e.parent === id && e.kind === "state")) {
      const views = [{ id: "state-graph", name: "状态流转" }];
      if (graph.entities.some((e) => e.parent === id && e.kind === "event")) views.push({ id: "state-matrix", name: "完备性" });
      return views;
    }
    if (item && item.kind === "function" && graph.entities.some((e) => e.parent === id && e.kind === "step")) return [{ id: "flow", name: "控制流" }];
    const views = [{ id: "relations", name: "关系" }];
    const ids = objectScope(graph, id);
    const sub = { ...graph, entities: graph.entities.filter((e) => ids.has(e.id)) };
    if ((!item || ["module", "domain"].includes(item.kind)) && available(sub, "hotspot").state === "ready") views.push({ id: "hotspot", name: "改动热点" });
    return views;
  }
  function projectObject(graph, id, view) {
    const item = directory(graph).items.find((e) => e.id === id);
    // A rule is looked at on the object it constrains; the page replays its counterexample there.
    if (item && item.category === "invariant") {
      const base = projectObject(graph, item.scope);
      return { ...base, item, views: base.views.slice(0, 1), view: base.views[0].id, targets: [...base.targets, id] };
    }
    if (item && item.category === "paradigm") {
      const one = soleMachine(graph, item);
      if (one) { const base = projectObject(graph, one); return { ...base, item, views: base.views.slice(0, 1), view: base.views[0].id, targets: [...base.targets, id] }; }
      const diagram = paradigmDiagram(graph, item);
      return { diagram, item, view: "roles", views: objectViews(graph, id), targets: [id, ...elementIds(diagram)] };
    }
    const choices = objectViews(graph, id);
    const chosen = choices.find((v) => v.id === view) || choices[0];
    const inside = objectScope(graph, id);
    let diagram;
    if (chosen.id !== "relations") {
      const sub = chosen.id === "hotspot" ? { ...graph, entities: graph.entities.filter((e) => inside.has(e.id)) } : graph;
      diagram = project(sub, chosen.id, id || undefined);
    } else if (!id) {
      const kinds = graph.entities.some((e) => e.kind === "module") ? ["module", "domain"] : graph.entities.some((e) => e.kind === "service") ? ["service", "domain"] : uniq(graph.entities.map((e) => e.kind));
      diagram = projectGraph(graph, index(graph), { nodes: kinds, edges: uniq(graph.relations.map((r) => r.kind)), layout: "layered", group: "layer" });
    } else {
      const visible = new Set(inside);
      for (const r of graph.relations) if (inside.has(r.from) || inside.has(r.to)) { visible.add(r.from); visible.add(r.to); }
      const sub = { ...graph, entities: graph.entities.filter((e) => visible.has(e.id)), relations: graph.relations.filter((r) => visible.has(r.from) && visible.has(r.to) && (inside.has(r.from) || inside.has(r.to))) };
      diagram = projectGraph(sub, index(sub), { nodes: uniq(sub.entities.map((e) => e.kind)), edges: uniq(sub.relations.map((r) => r.kind)), layout: "layered-lr" });
      for (const n of diagram.nodes) {
        const e = sub.entities.find((x) => x.id === n.id);
        n.external = !inside.has(n.id);
        n.sub = `${n.external ? "外部 · " : ""}${KIND_NAMES[e.kind] || e.kind}`;
        Object.assign(n, nodeSize(n));
      }
      // Re-layout after adding type labels, whose widths can exceed names.
      diagram = finishGraph(diagram.nodes, diagram.edges.map((e) => { const copy = { ...e }; delete copy.points; delete copy.curve; return copy; }), layoutLayered(diagram.nodes, diagram.edges, { dir: "LR" }), {});
      if (!sub.relations.length) diagram.note = "未采集到相关关系";
    }
    const targets = new Set([...inside, ...elementIds(diagram)]);
    if (item && item.category === "trace") item.steps.forEach((s) => targets.add(s.id));
    if (item && item.category === "rules") item.rules.forEach((r) => targets.add(r.id));
    // `machine` names the model the page can simulate on this diagram.
    return { diagram, item: item || null, view: chosen.id, views: choices, targets: [...targets], ...(chosen.id === "state-graph" ? { machine: id } : {}) };
  }


  /* ---------- the desktop: what the page shows before any diagram is chosen ---------- */
  const CONTAINERS = ["domain", "module"];
  const INNER_KINDS = ["state", "event", "step", "column"];
  /** Which object holds which, from `parent` and from contains / belongs-to relations. */
  function holders(graph) {
    const up = new Map();
    for (const e of graph.entities) if (e.parent) up.set(e.id, e.parent);
    for (const r of graph.relations) {
      if (r.kind === "contains" && !up.has(r.to)) up.set(r.to, r.from);
      if (r.kind === "belongs-to" && !up.has(r.from)) up.set(r.from, r.to);
    }
    // What nobody placed is placed by where its source file lies.
    for (const l of bridge(graph).links) if (!up.has(l.from)) up.set(l.from, l.to);
    const down = new Map();
    for (const [child, parent] of up) { if (!down.has(parent)) down.set(parent, []); down.get(parent).push(child); }
    return { up, down };
  }
  /** The object tree: domains and modules with what they hold, then whatever belongs to no module, by kind. */
  function tree(graph) {
    const ix = index(graph);
    const { up, down } = holders(graph);
    const placed = new Set();
    const node = (id, seen) => {
      const e = ix.ent.get(id);
      placed.add(id);
      const next = new Set(seen).add(id);
      return { id, name: e.name, kind: e.kind, children: (down.get(id) || []).filter((c) => ix.ent.has(c) && !next.has(c)).map((c) => node(c, next)) };
    };
    const isContainer = (id) => ix.ent.has(id) && CONTAINERS.includes(ix.ent.get(id).kind);
    const roots = graph.entities.filter((e) => CONTAINERS.includes(e.kind) && !isContainer(up.get(e.id))).map((e) => node(e.id, new Set()));
    const groups = new Map();
    const add = (kind, item) => { if (!groups.has(kind)) groups.set(kind, []); groups.get(kind).push(item); };
    for (const e of graph.entities) if (!placed.has(e.id) && !ix.ent.has(up.get(e.id))) add(e.kind, node(e.id, new Set()));
    for (const t of graph.traces || []) add(t.kind, { id: t.id, name: t.name, kind: t.kind, children: [] });
    for (const t of graph.tables || []) add("rules", { id: t.id, name: t.name, kind: "rules", children: [] });
    return { roots, loose: [...groups].map(([kind, items]) => ({ kind, name: KIND_NAMES[kind] || kind, items })) };
  }

  const LENS_OF = { relations: "structure", hotspot: "structure", roles: "structure", "state-graph": "behaviour", "state-matrix": "behaviour", flow: "behaviour", decision: "behaviour", sequence: "behaviour", waterfall: "behaviour", flame: "behaviour" };
  const LENS_NAMES = { overview: "概览", structure: "结构", behaviour: "行为" };
  /**
   * The lenses an object can be looked through, by the question they answer: what is it (overview),
   * what is it connected to (structure), how does it run (behaviour). A lens without data is left out.
   */
  function lenses(graph, id) {
    const views = objectViews(graph, id);
    const item = id ? directory(graph).items.find((x) => x.id === id) : null;
    const out = [];
    const entity = item && item.category === "entity";
    // An object opens on its dossier; only a project opens on a map.
    if (!id) out.push({ id: "overview", name: LENS_NAMES.overview, views: [] });
    else if (entity) {
      // Something that runs and is connected to nothing else has only its behaviour to show.
      const d = views.some((v) => LENS_OF[v.id] === "behaviour") ? dossier(graph, id, []) : null;
      if (!d || d.panorama || d.threads.length || d.impact.total) out.push({ id: "overview", name: "档案", views: [] });
    }
    for (const lens of entity ? ["behaviour"] : ["structure", "behaviour"]) {
      const list = views.filter((v) => LENS_OF[v.id] === lens);
      if (list.length) out.push({ id: lens, name: LENS_NAMES[lens], views: list });
    }
    // Something that runs opens on how it runs.
    const first = out.find((l) => l.id === "behaviour") && id ? "behaviour" : out[0].id;
    return out.map((l) => ({ ...l, default: l.id === first }));
  }

  /** The object a conclusion is best looked at on: its machine or paradigm, else the first thing it points at that can be opened. */
  function locate(graph, c) {
    if (c.rule) return c.id;
    if (c.paradigm) return c.paradigm;
    const ix = index(graph);
    const owner = new Map();
    for (const t of graph.traces || []) { owner.set(t.id, t.id); for (const st of t.steps || []) owner.set(st.id, t.id); }
    for (const t of graph.tables || []) { owner.set(t.id, t.id); for (const r of t.rules || []) owner.set(r.id, t.id); }
    for (const t of c.targets) {
      if (owner.has(t)) return owner.get(t);
      const gap = /^gap:(.+):[^:]*$/.exec(t);
      if (gap && owner.has(gap[1])) return gap[1];
      const e = ix.ent.get(t) || ix.ent.get((ix.rel.get(t) || {}).from) || ix.ent.get((/^pair:(.+?)\|/.exec(t) || [])[1]);
      if (!e) continue;
      // Something that only exists inside a machine or a function is shown on that parent.
      const parent = INNER_KINDS.includes(e.kind) ? ix.ent.get(e.parent) : null;
      return parent ? parent.id : e.id;
    }
    return null;
  }

  /** The parts a map of this scope is cut into: the modules of a project, or what an object directly holds. */
  function mapUnits(graph, id) {
    const ix = index(graph);
    const { down } = holders(graph);
    if (id) {
      const direct = (down.get(id) || []).map((c) => ix.ent.get(c)).filter(Boolean);
      for (const kinds of [CONTAINERS, ["file"]]) { const list = direct.filter((e) => kinds.includes(e.kind)); if (list.length >= 2) return list; }
      return direct.filter((e) => !INNER_KINDS.includes(e.kind));
    }
    const modules = ofKind(graph, ["module"]).filter((m) => !(down.get(m.id) || []).some((c) => (ix.ent.get(c) || {}).kind === "module"));
    if (modules.length >= 2) return modules;
    for (const kind of ["service", "class", "table", "machine", "function", "file"]) { const list = ofKind(graph, [kind]); if (list.length >= 2) return list; }
    return graph.entities.filter((e) => !INNER_KINDS.includes(e.kind));
  }
  const tally = (list) => ({ proved: list.filter((c) => c.status === "proved").length, refuted: list.filter((c) => c.status === "refuted").length, unchecked: list.filter((c) => c.status === "unchecked").length });
  /**
   * The panorama of a project or of one container: its parts as a map (area = size, colour = worst problem),
   * the counts that matter, the first things to look at, and what can be run.
   */
  function home(graph, id, list) {
    const all = list || claims(graph);
    const ix = index(graph);
    const inside = objectScope(graph, id);
    const related = id ? all.filter((c) => c.targets.some((t) => inside.has(t))) : all;
    const open = related.filter((c) => c.status !== "proved" && !c.partOf);
    const every = mapUnits(graph, id);
    // Tests, examples and tooling would drown the product code by sheer size, so the map leaves them to the tree.
    const core = every.filter((e) => !(e.attrs || {}).auxiliary);
    const units = core.length >= 2 ? core : every;
    const scopes = new Map(units.map((e) => [e.id, objectScope(graph, e.id)]));
    const locOf = (e) => (e.metrics && e.metrics.loc > 0 ? e.metrics.loc : [...scopes.get(e.id)].reduce((sum, x) => { const f = ix.ent.get(x); return sum + (f && f.kind === "file" && f.metrics && f.metrics.loc > 0 ? f.metrics.loc : 0); }, 0));
    const loc = new Map(units.map((e) => [e.id, locOf(e)]));
    const sized = units.filter((e) => loc.get(e.id) > 0);
    const byLoc = sized.length * 2 >= units.length && sized.length > 0;
    const least = byLoc ? Math.min(...sized.map((e) => loc.get(e.id))) : 1;
    const { up } = holders(graph);
    const groupOf = (e) => {
      const seen = new Set();
      for (let x = ix.ent.get(up.get(e.id)); x && !seen.has(x.id); x = ix.ent.get(up.get(x.id))) { if (x.kind === "domain" && x.id !== id) return { key: x.id, name: x.name, order: 0 }; seen.add(x.id); }
      const layer = ix.layer.get(e.layer);
      return layer ? { key: layer.id, name: layer.name, order: layer.order } : { key: "", name: "", order: 99 };
    };
    const groups = new Map();
    for (const e of units) {
      const g = groupOf(e);
      if (!groups.has(g.key)) groups.set(g.key, { ...g, items: [] });
      const mine = open.filter((c) => c.severity && c.targets.some((t) => scopes.get(e.id).has(t)));
      groups.get(g.key).items.push({ id: e.id, label: e.name, kind: e.kind, debt: [...scopes.get(e.id)].reduce((sum, x) => { const f = ix.ent.get(x); return sum + (f && f.kind === "file" && f.metrics && !(f.attrs || {}).test ? (f.metrics.complexity || 0) * (f.metrics.churn || 0) : 0); }, 0), value: byLoc ? loc.get(e.id) || least : scopes.get(e.id).size, size: byLoc ? loc.get(e.id) : scopes.get(e.id).size, issues: mine.length, severity: mine.reduce((w, c) => (w === null || ORDER[c.severity] < ORDER[w] ? c.severity : w), null) });
    }
    const W = 1000, H = 520, tiles = [], frames = [];
    const outer = squarify([...groups.values()].sort(by("order")).map((g) => ({ ...g, value: g.items.reduce((sum, t) => sum + t.value, 0) })), 0, 0, W, H);
    for (const g of outer) {
      const head = g.item.name && g.h > 60 ? 24 : 0;
      if (g.item.name) frames.push({ label: head ? g.item.name : "", x: g.x, y: g.y, w: g.w, h: g.h });
      for (const c of squarify(g.item.items, g.x + 4, g.y + head + 4, g.w - 8, g.h - head - 8)) tiles.push({ ...c.item, x: c.x, y: c.y, w: c.w, h: c.h });
    }
    const plain = open.filter((c) => !c.rule && !c.paradigm);
    const urgent = (c) => (c.status === "refuted" || c.status === "inferred") && c.severity !== "info";
    // Most certain first: rules and paradigms, then what a detector computed, then the agent's judgement.
    const sure = (c) => (c.rule || c.paradigm ? 0 : c.status === "refuted" ? 1 : 2);
    const others = new Map();
    if (!id) for (const e of graph.entities) if (!CONTAINERS.includes(e.kind) && !INNER_KINDS.includes(e.kind) && e.kind !== "file" && !units.includes(e)) others.set(e.kind, (others.get(e.kind) || 0) + 1);
    return {
      width: W, height: H, unit: byLoc ? "代码行数" : "包含的对象数", sized: byLoc, hidden: every.length - units.length, frames, tiles,
      numbers: {
        rules: tally(related.filter((c) => c.rule)),
        paradigms: tally(related.filter((c) => c.paradigm)),
        // How many of the rules a test ties to the code; null when no tests were collected.
        pinned: relsOf(graph, ["verifies"]).length ? { total: related.filter((c) => c.rule && c.status !== "unchecked").length, tested: related.filter((c) => c.rule && c.proof.level >= 3).length } : null,
        issues: { critical: plain.filter((c) => c.severity === "critical").length, warn: plain.filter((c) => c.severity === "warn").length, info: plain.filter((c) => c.severity === "info").length },
      },
      start: open.filter(urgent).sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || sure(a) - sure(b)).slice(0, 3).map((c) => ({ id: c.id, title: c.title, severity: c.severity, status: c.status, at: locate(graph, c) })),
      ledger: ledger(graph, all, id ? inside : null),
      runnable: ofKind(graph, ["machine"]).filter((m) => inside.has(m.id) && simulator(graph, m.id).ok).map((m) => ({ id: m.id, name: m.name })),
      others: [...others].map(([kind, n]) => ({ kind, name: KIND_NAMES[kind] || kind, n })).sort((a, b) => b.n - a.n),
      change: !id && graph.meta.previous ? diff(graph.meta.previous, graph, all) : null,
    };
  }

  /**
   * Where this graph comes from and how far it can be trusted, as the three medallion tiers:
   * bronze (what was collected), silver (the validated graph), gold (the conclusions drawn from it).
   */
  function lineage(graph, list) {
    const all = (list || claims(graph)).filter((c) => !c.partOf);
    const meta = graph.meta || {};
    const inputs = meta.inputs || [];
    const bronze = { id: "bronze", name: "铜 · 原始采集", state: inputs.length ? (meta.dirty ? "warn" : "ok") : "unknown", lines: [] };
    for (const i of inputs) bronze.lines.push(`${i.file}：${i.by === "agent" ? "编程助手读代码写下" : `脚本 ${i.by} 采集`}，${i.items} 项${i.digest ? `（${i.digest}）` : ""}`);
    if (!inputs.length) bronze.lines.push(meta.synthetic ? "虚构的示例项目，不是从真实仓库采集的" : "这份图谱没有记录自己由哪些材料生成");
    if (meta.commit) bronze.lines.push(`对应提交 ${String(meta.commit).slice(0, 10)}${meta.historyDays ? `，改动历史取近 ${meta.historyDays} 天` : ""}`);
    if (meta.dirty) bronze.lines.push("采集时工作区有未提交的改动，行号对应的是当时的文件");
    const check = validate(graph);
    const conflicts = meta.conflicts || [];
    const silver = { id: "silver", name: "银 · 统一图谱", state: check.errors.length ? "bad" : conflicts.length ? "warn" : "ok", lines: [] };
    silver.lines.push(check.errors.length ? `图谱不合格：${check.errors.length} 处错误` : `图谱合格（${meta.schema}）：${(graph.entities || []).length} 个实体、${(graph.relations || []).length} 条关系`);
    silver.lines.push(conflicts.length ? `合并时拦下 ${conflicts.length} 处想改写实测值的冲突，保留了实测值` : inputs.length ? "合并时没有冲突" : "没有合并记录");
    for (const c of conflicts.slice(0, 3)) silver.lines.push(`${c.id} 的 ${c.field}：保留 ${JSON.stringify(c.kept)}，拒绝 ${JSON.stringify(c.rejected)}`);
    if (meta.generatedAt) silver.lines.push(`生成于 ${meta.generatedAt}`);
    const n = (st) => all.filter((c) => c.status === st).length;
    const checked = n("proved") + n("refuted");
    const gold = { id: "gold", name: "金 · 结论", state: !all.length ? "unknown" : n("unchecked") + n("inferred") > checked ? "warn" : "ok", lines: [] };
    gold.lines.push(`共 ${all.length} 条结论`, `机器检查过的 ${checked} 条：${n("proved")} 条通过，${n("refuted")} 条有违反`, `仅为推断的 ${n("inferred")} 条`, `未检查的 ${n("unchecked")} 条`);
    return [bronze, silver, gold];
  }

  /* ---------- the query interface: the same graph, asked instead of looked at ---------- */
  /** Finds an object by id, or by the path of the file it was read from. */
  function resolve(graph, key) {
    const items = directory(graph).items;
    const exact = items.find((x) => x.id === key);
    if (exact) return exact.id;
    const path = String(key).replace(/^\.\//, "");
    const hits = items.filter((x) => x.source && (x.source.file === path || x.source.file.endsWith(`/${path}`) || path.endsWith(`/${x.source.file}`)));
    const best = hits.find((x) => x.kind === "file") || hits.find((x) => x.kind === "module") || hits[0];
    return best ? best.id : null;
  }
  /** What an object is: where it sits, what it uses and is used by, what must hold for it, and how it runs. */
  function describe(graph, id, list) {
    const all = list || claims(graph);
    const ix = index(graph);
    const item = directory(graph).items.find((x) => x.id === id);
    if (!item) return null;
    const inside = objectScope(graph, id);
    (item.steps || item.rules || []).forEach((x) => inside.add(x.id));
    const { up } = holders(graph);
    const path = [];
    const seen = new Set();
    for (let x = ix.ent.get(up.get(id)); x && !seen.has(x.id); x = ix.ent.get(up.get(x.id))) { path.unshift({ id: x.id, name: x.name, kind: x.kind }); seen.add(x.id); }
    const link = (dir) => {
      const out = new Map();
      for (const r of graph.relations) {
        if (r.kind === "contains" || r.kind === "belongs-to" || r.kind === "ignores") continue;
        const here = dir === "out" ? r.from : r.to, there = dir === "out" ? r.to : r.from;
        if (!inside.has(here) || inside.has(there) || out.has(`${r.kind}|${there}`)) continue;
        const e = ix.ent.get(there);
        out.set(`${r.kind}|${there}`, { id: there, name: e.name, kind: e.kind, via: r.kind, source: r.source });
      }
      return [...out.values()];
    };
    const layer = ix.layer.get(item.layer);
    const sim = item.kind === "machine" ? simulator(graph, id) : null;
    const model = sim && sim.ok ? machineModel(graph, ix, ix.ent.get(id)) : null;
    const nameOf = (x) => (ix.ent.get(x) || {}).name || x;
    return {
      id, name: item.name, kind: item.kind, kindName: KIND_NAMES[item.kind] || item.kind, source: item.source, origin: item.origin, path,
      layer: layer ? layer.name : null,
      roles: alignment(graph).flatMap((a) => a.roles.filter((r) => r.members.includes(id)).map((r) => ({ paradigm: a.name, role: r.name }))),
      contains: inside.size - 1,
      // The same dossier the page shows, without its diagram.
      ...(() => { const d = item.category === "entity" ? dossier(graph, id, all) : null; return d ? { page: d.id === id ? null : { id: d.id, name: d.name, kind: d.kind }, facts: d.facts.map((f) => f.text), threads: d.threads.map((t) => ({ id: t.id, name: t.name, kind: t.kind, measured: t.measured, steps: t.count, ...(t.ms !== undefined ? { ms: t.ms, totalMs: t.totalMs, share: t.share, rank: t.rank, among: t.among, slowest: t.slowest } : { as: t.as }) })), runs: d.runs, located: d.located, heat: d.heat, guards: d.guards, packages: d.packages.items } : { page: null, facts: [], threads: [], runs: [], located: null, heat: null, guards: null, packages: [] }; })(),
      uses: link("out"), usedBy: link("in"),
      claims: all.filter((c) => !c.partOf && c.targets.some((t) => inside.has(t))).map((c) => ({ id: c.id, status: c.status, severity: c.severity, title: c.title, why: c.why, evidence: c.evidence || [], proof: c.proof.name, ...(c.accept ? { accept: c.accept } : {}), ...(c.tests ? { tests: c.tests } : {}) })),
      model: model ? {
        states: model.states.map((x) => ({ name: x.name, initial: !!(x.attrs || {}).initial, final: !!(x.attrs || {}).final })),
        vars: model.vars.map((v) => ({ name: v.name, label: v.label || v.name, values: v.values, init: v.init })),
        actions: model.trans.map((t) => ({ from: nameOf(t.r.from), label: t.r.label || "", to: nameOf(t.r.to), guard: (t.r.attrs || {}).guard || null, effect: (t.r.attrs || {}).effect || null, source: t.r.source })),
      } : null,
    };
  }
  /** Who is affected when this object changes: everything that depends on it, directly or through others, nearest first. */
  function impact(graph, id) {
    const ix = index(graph);
    const start = objectScope(graph, id);
    // An edge points from the one that is affected to the one it relies on.
    const edges = [];
    for (const r of graph.relations) {
      if (["depends", "reads", "references", "navigates", "calls", "hosts", "uses"].includes(r.kind)) edges.push([r.from, r.to]);
      else if (r.kind === "writes") edges.push([r.to, r.from]);
    }
    const dist = new Map([...start].map((x) => [x, 0]));
    const queue = [...start];
    while (queue.length) {
      const v = queue.shift();
      for (const [from, to] of edges) if (to === v && !dist.has(from)) { dist.set(from, dist.get(v) + 1); queue.push(from); }
    }
    return [...dist].filter(([x, d]) => d > 0 && ix.ent.has(x)).map(([x, d]) => { const e = ix.ent.get(x); return { id: x, name: e.name, kind: e.kind, distance: d, source: e.source }; }).sort((a, b) => a.distance - b.distance || (a.name < b.name ? -1 : 1));
  }

  /* ---------- change between two collections ---------- */
  /** What a later run compares itself with: every conclusion's status, without the graph itself. */
  function snapshot(graph, list) {
    const out = { generatedAt: graph.meta.generatedAt || null, commit: graph.meta.commit || null, entities: (graph.entities || []).length, relations: (graph.relations || []).length, claims: {} };
    const all = list || claims(graph);
    for (const c of all) if (!c.partOf) out.claims[c.id] = { status: c.status, severity: c.severity, title: c.title, level: c.proof ? c.proof.level : null, ...(c.rule ? { rule: true } : {}), ...(NEEDS_TRACE.includes(c.detector) && c.gain && c.gain.trace ? { trace: c.gain.trace } : {}) };
    out.totals = ledger(graph, all).totals;
    return out;
  }
  /**
   * What changed between two collections of the same project. Each side is a graph or a snapshot of one.
   * added: violations that were not there; fixed: violations that are gone; weakened: passed before, unchecked now.
   */
  function diff(before, after, list) {
    const full = (x) => Array.isArray(x.entities);
    const a = full(before) ? snapshot(before) : before, b = full(after) ? snapshot(after, list) : after;
    const bad = (c) => !!c && (c.status === "refuted" || c.status === "inferred");
    const pick = (id, c) => ({ id, title: c.title, severity: c.severity, status: c.status });
    const out = { since: { generatedAt: a.generatedAt, commit: a.commit }, added: [], fixed: [], weakened: [], downgraded: [], structure: { entities: b.entities - a.entities, relations: b.relations - a.relations } };
    for (const [id, c] of Object.entries(b.claims)) {
      if (bad(c) && !bad(a.claims[id])) out.added.push(pick(id, c));
      if (c.status === "unchecked" && a.claims[id] && a.claims[id].status === "proved") out.weakened.push(pick(id, c));
      // Same conclusion, less behind it: a test that pinned it is gone, or a measurement is.
      const was = a.claims[id];
      if (was && typeof was.level === "number" && typeof c.level === "number" && c.status !== "unchecked" && c.level < was.level) out.downgraded.push({ ...pick(id, c), from: PROOF[was.level], to: PROOF[c.level] });
    }
    for (const [id, c] of Object.entries(a.claims)) {
      if (bad(c) && !bad(b.claims[id])) out.fixed.push(pick(id, c));
      if (!b.claims[id] && (c.rule || c.level >= 3)) out.downgraded.push({ ...pick(id, c), from: PROOF[c.level] || "模型规则", to: "证据缺失" });
    }
    // How the sums of what could be gained moved; only when the earlier run recorded them.
    if (a.totals && b.totals) out.totals = Object.keys(UNITS).filter((u) => (a.totals[u] || 0) !== (b.totals[u] || 0)).map((u) => ({ unit: u, name: UNITS[u], before: a.totals[u] || 0, after: b.totals[u] || 0 }));
    if (full(before) && full(after)) {
      const ids = (g, key) => new Set((g[key] || []).map((x) => x.id));
      const delta = (key) => { const x = ids(before, key), y = ids(after, key); return { added: [...y].filter((i) => !x.has(i)), removed: [...x].filter((i) => !y.has(i)) }; };
      out.structure.entityIds = delta("entities");
      out.structure.relationIds = delta("relations");
    }
    return out;
  }

  /* ---- the ledger: what is worth doing first, in real units ---- */
  const BASIS_RANK = { measured: 0, computed: 1, estimated: 2 };
  /**
   * Open conclusions that carry a number, grouped by the unit of what fixing them gains, best return first:
   * measured before computed before estimated, then gain per line that has to be touched. Units are never
   * mixed into one score. Suspicions about performance that have no number yet are listed apart.
   */
  function ledger(graph, list, scope) {
    const all = (list || claims(graph)).filter((c) => c.status !== "proved" && c.status !== "unchecked" && (!scope || c.targets.some((t) => scope.has(t))));
    const cost = (c) => Math.max(10, (c.effort && c.effort.lines) || ((c.effort && c.effort.files) || 1) * 40);
    const row = (c) => ({ id: c.id, title: c.title, severity: c.severity, status: c.status, detector: c.detector || null, gain: c.gain || null, effort: c.effort || null, at: locate(graph, c) });
    const groups = Object.keys(UNITS).map((unit) => {
      const items = all.filter((c) => c.gain && c.gain.unit === unit).sort((a, b) => BASIS_RANK[a.gain.basis] - BASIS_RANK[b.gain.basis] || b.gain.value / cost(b) - a.gain.value / cost(a) || b.gain.value - a.gain.value);
      // Upper bounds overlap what they bound, so they are left out of the sum.
      return { unit, name: UNITS[unit], total: items.filter((c) => !c.gain.upper).reduce((n, c) => n + c.gain.value, 0), items: items.map(row) };
    }).filter((g) => g.items.length);
    const suspects = all.filter((c) => !c.gain && c.suspect && ["n-plus-one", "quadratic", "reinvented"].includes(c.detector)).map(row);
    // Only time and lines add up; complexity × churn of a file and of its functions overlap.
    for (const g of groups) if (!["ms", "lines", "reuse"].includes(g.unit)) g.total = null;
    return { groups, suspects, totals: Object.fromEntries(groups.filter((g) => g.total !== null).map((g) => [g.unit, g.total])) };
  }

  /* ---------- bridges: joining what was collected apart, by file path only ---------- */
  const LEAF_KINDS = ["column", "step", "state", "event", "file", "participant"];
  const dirOf = (file) => (file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "");
  const hasExt = (file) => /\.[A-Za-z0-9]+$/.test(file.slice(file.lastIndexOf("/") + 1));
  // Only code is "in" a folder; a table, a dataset or a deployed service is not where the file describing it lies.
  const BRIDGED = ["file", "class", "function", "machine", "route", "component", "rules"];
  const bridgeCache = new WeakMap();
  /**
   * Where an object lives when the collectors did not say: in the file entity read from the same file,
   * else in the deepest module whose folder holds its source file. Nothing is matched by name.
   * The links are derived each time from the graph and are never written back into it.
   */
  function bridge(graph) {
    if (bridgeCache.has(graph)) return bridgeCache.get(graph);
    const held = new Set();
    for (const e of graph.entities || []) if (e.parent) held.add(e.id);
    for (const r of graph.relations || []) { if (r.kind === "contains") held.add(r.to); if (r.kind === "belongs-to") held.add(r.from); }
    const files = new Map();
    for (const e of graph.entities || []) if (e.kind === "file" && e.source && !files.has(e.source.file)) files.set(e.source.file, e.id);
    const modules = (graph.entities || []).filter((e) => e.kind === "module" && e.source && e.source.file)
      .map((e) => ({ id: e.id, dir: (e.attrs || {}).dir || (hasExt(e.source.file) ? dirOf(e.source.file) : e.source.file) }))
      .filter((m) => m.dir).sort((a, b) => b.dir.length - a.dir.length);
    const links = [];
    const place = (x, kind) => {
      const file = x.source && x.source.file;
      if (!file || held.has(x.id) || !BRIDGED.includes(kind)) return;
      const same = kind !== "file" && files.get(file);
      const mod = same ? null : modules.find((m) => file.startsWith(`${m.dir}/`));
      const to = same || (mod && mod.id);
      if (to && to !== x.id) links.push({ id: `bridge:${x.id}`, kind: "located-in", from: x.id, to, origin: "derived", source: { file }, basis: same ? "与该文件同一出处" : `出处文件位于 ${mod.dir}/` });
    };
    for (const e of graph.entities || []) place(e, e.kind);
    for (const t of graph.tables || []) place(t, "rules");
    const out = { links, up: new Map(links.map((l) => [l.from, l.to])) };
    bridgeCache.set(graph, out);
    return out;
  }
  /** What a participant of an interaction stands for, when a `represents` relation says so. */
  function standsFor(graph) {
    const m = new Map();
    for (const r of graph.relations || []) if (r.kind === "represents") m.set(r.from, r.to);
    return m;
  }
  /**
   * The page an object is shown on. Things that say little alone (a column, a step, a state, a file)
   * open the object that holds them, with themselves in focus.
   */
  function pageOf(graph, id) {
    const ix = index(graph);
    const e = ix.ent.get(id);
    // A function with a flow of its own is a page; one that is only measured is shown where it lives.
    const leaf = (x) => LEAF_KINDS.includes(x.kind) || (x.kind === "function" && !kids(ix, x.id, "step").length);
    if (!e || !leaf(e)) return { page: id, focus: null };
    const { up } = holders(graph);
    if (e.kind === "participant") {
      const real = standsFor(graph).get(id);
      if (real && ix.ent.has(real)) return { page: pageOf(graph, real).page, focus: id };
      const t = (graph.traces || []).find((x) => (x.steps || []).some((s) => s.from === id || s.to === id));
      return t ? { page: t.id, focus: id } : { page: id, focus: null };
    }
    const seen = new Set([id]);
    let at = up.get(id);
    while (at && ix.ent.has(at) && leaf(ix.ent.get(at)) && !seen.has(at)) { seen.add(at); at = up.get(at); }
    if (at && !ix.ent.has(at) && (graph.tables || []).some((t) => t.id === at)) return { page: at, focus: id };
    return at && ix.ent.has(at) ? { page: at, focus: id } : { page: id, focus: null };
  }

  /** The objects that hold this one, outermost first. */
  function pathOf(graph, id) {
    const ix = index(graph);
    const { up } = holders(graph);
    const path = [];
    const seen = new Set([id]);
    for (let x = ix.ent.get(up.get(id)); x && !seen.has(x.id); x = ix.ent.get(up.get(x.id))) { path.unshift({ id: x.id, name: x.name, kind: x.kind }); seen.add(x.id); }
    return path;
  }

  /* ---------- the dossier: everything the graph knows about one object, on one page ---------- */
  const EDGE_WORD = { reads: "读", writes: "写", calls: "调用", references: "引用", navigates: "跳转", grants: "授权", represents: "即", hosts: "承载", uses: "引用库" };
  const STRUCTURAL = ["contains", "belongs-to", "ignores", "cochange", "transition", "flow", "represents", "duplicates", "verifies"];
  const DATA_KINDS = ["table", "dataset"];
  const LANES = ["谁在用它", "它本身", "它用了谁", "它读写的数据"];
  const fmtMs = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)}s` : `${Math.round(ms)}ms`);

  /**
   * How something outside an object is named on that object's page: by the page it is shown on, and on a
   * module's or domain's page by the module that holds it, so the neighbours are at the same level.
   */
  function liftOut(graph, ix, up, x, self, above, scope) {
    const ok = (p) => ix.ent.has(p) && !above.has(p) && !scope.has(p);
    const page = pageOf(graph, x).page;
    let best = ok(page) ? page : x;
    if (CONTAINERS.includes(self.kind)) for (let p = best, n = 0; p && n < 50; p = up.get(p), n++) if (ok(p) && ix.ent.get(p).kind === "module") { best = p; break; }
    return best;
  }

  /** One diagram across every kind of relation: who uses the object, what it holds, what it uses, the data it touches. */
  function panoramaOf(graph, ix, id, scope, flagged) {
    const { up, down } = holders(graph);
    const self = ix.ent.get(id);
    const members = (down.get(id) || []).map((c) => ix.ent.get(c)).filter((e) => e && !INNER_KINDS.includes(e.kind));
    const memberOf = new Map();
    for (const m of members) for (const x of objectScope(graph, m.id)) memberOf.set(x, m.id);
    const above = new Set();
    for (let x = up.get(id), n = 0; x && n < 50; x = up.get(x), n++) above.add(x);
    const inner = (x) => memberOf.get(x) || id;
    const outer = (x) => liftOut(graph, ix, up, x, self, above, scope);
    const lane = new Map();
    const raw = [];
    for (const r of graph.relations || []) {
      if (STRUCTURAL.includes(r.kind) || (r.kind === "uses" && self.kind !== "package")) continue;
      const a = scope.has(r.from), b = scope.has(r.to);
      if (!a && !b) continue;
      const from = a ? inner(r.from) : outer(r.from), to = b ? inner(r.to) : outer(r.to);
      if (from === to || !ix.ent.has(from) || !ix.ent.has(to)) continue;
      raw.push({ r, from, to });
      if (a && b) continue;
      const there = a ? to : from;
      const isData = DATA_KINDS.includes(ix.ent.get(there).kind) && !DATA_KINDS.includes(self.kind);
      const want = isData ? 3 : a ? 2 : 0;
      // Something on both sides is shown where it is the more surprising: among the users.
      if (!lane.has(there) || (want === 0 && lane.get(there) === 2)) lane.set(there, want);
    }
    // Module-level and file-level collectors both report the same dependency; keep the finer one.
    const fine = new Set(raw.filter((x) => x.from !== id && x.to !== id).flatMap((x) => [`>${x.to}`, `${x.from}>`]));
    const edgesIn = raw.filter((x) => !(members.length && ((x.from === id && fine.has(`>${x.to}`)) || (x.to === id && fine.has(`${x.from}>`)))));
    const showSelf = !members.length || edgesIn.some((x) => x.from === id || x.to === id);
    const fold = (ids, max, tag) => {
      const order = [...ids].sort((p, q) => (flagged.has(q) - flagged.has(p)) || (edgesIn.filter((x) => x.from === q || x.to === q).length - edgesIn.filter((x) => x.from === p || x.to === p).length) || (ix.ent.get(p).name < ix.ent.get(q).name ? -1 : 1));
      if (order.length <= max) return { keep: order, rest: [] };
      return { keep: order.slice(0, max - 1), rest: order.slice(max - 1), tag };
    };
    const lanes = [
      fold([...lane].filter(([, l]) => l === 0).map(([x]) => x), 6, "users"),
      fold(members.map((m) => m.id), 8, "inside"),
      fold([...lane].filter(([, l]) => l === 2).map(([x]) => x), 6, "used"),
      fold([...lane].filter(([, l]) => l === 3).map(([x]) => x), 6, "data"),
    ];
    const alias = new Map();
    const nodes = [];
    const add = (e, rank, extra) => { const n = { id: e.id, label: e.name, shape: e.kind === "table" && !(extra && extra.external) ? "table" : "box", rank, ...extra }; if (e.kind === "table" && !(extra && extra.external)) n.fields = kids(ix, e.id, "column").slice(0, 8).map((c) => c.name); else n.sub = `${KIND_NAMES[e.kind] || e.kind}${extra && extra.note ? ` · ${extra.note}` : ""}`; if (e.origin === "inferred") n.ghost = true; delete n.note; nodes.push(Object.assign(n, nodeSize(n))); };
    lanes.forEach((l, rank) => {
      if (rank === 1 && showSelf) add(self, 1, { self: true });
      for (const x of l.keep) add(ix.ent.get(x), rank, rank === 1 ? {} : { external: true });
      if (l.rest.length) {
        const n = { id: `more:${id}:${l.tag}`, label: `其余 ${l.rest.length} 个`, shape: "pill", rank, ghost: true, folded: l.rest };
        nodes.push(Object.assign(n, nodeSize(n)));
        for (const x of l.rest) alias.set(x, n.id);
      }
    });
    if (nodes.length < 2) return null;
    const shown = new Set(nodes.map((n) => n.id));
    const merged = new Map();
    for (const x of edgesIn) {
      const from = alias.get(x.from) || x.from, to = alias.get(x.to) || x.to;
      if (from === to || !shown.has(from) || !shown.has(to)) continue;
      const key = `${from}>${to}`;
      if (!merged.has(key)) merged.set(key, { id: x.r.id, from, to, ids: [], words: [], dashed: true });
      const e = merged.get(key);
      e.ids.push(x.r.id);
      const word = EDGE_WORD[x.r.kind];
      if (word && !e.words.includes(word)) e.words.push(word);
      if (x.r.origin !== "inferred") e.dashed = false;
    }
    const edges = [...merged.values()].map((e) => { const out = { id: e.id, from: e.from, to: e.to, ids: e.ids }; const label = [e.words.join("/"), e.ids.length > 1 ? `${e.ids.length} 处` : ""].filter(Boolean).join(" · "); if (label) out.label = label; if (e.dashed) out.dashed = true; return out; });
    // Lanes without anything in them take no room.
    const used = uniq(nodes.map((n) => n.rank)).sort();
    nodes.forEach((n) => (n.rank = used.indexOf(n.rank)));
    const lay = layoutLayered(nodes, edges, { dir: "TB", gapMain: 78, gapCross: 26, padX: 104, padY: 46 });
    const bands = used.map((l, i) => { const b = lay.bandAt(i); return { label: l === 1 && members.length ? "它里面有什么" : LANES[l], y: b.at - 30, h: b.size + 60 }; });
    nodes.forEach((n) => delete n.rank);
    return finishGraph(nodes, edges, lay, { bands });
  }

  /** What passes through a scope: each trace with a step that runs there, and how much of it. */
  function threadsOf(graph, ix, scope, liftTo) {
    const stands = standsFor(graph);
    const real = (p) => stands.get(p) || p;
    const out = [];
    for (const t of graph.traces || []) {
      const steps = t.steps || [];
      if (t.kind === "interaction") {
        const mine = steps.filter((s) => [s.from, s.to].some((p) => scope.has(p) || scope.has(real(p))));
        if (!mine.length) continue;
        const names = uniq(mine.flatMap((s) => [s.from, s.to]).filter((p) => scope.has(p) || scope.has(real(p))).map((p) => ix.ent.get(p).name));
        out.push({ id: t.id, name: t.name, kind: t.kind, kindName: KIND_NAMES[t.kind], measured: t.measured, steps: mine.map((s) => s.id), count: mine.length, of: steps.length, as: names, touches: uniq(steps.flatMap((s) => [s.from, s.to]).map(real).filter((x) => ix.ent.has(x)).map(liftTo)), source: t.source });
        continue;
      }
      const located = steps.filter((s) => s.at && ix.ent.has(s.at));
      const mine = located.filter((s) => scope.has(s.at));
      if (!mine.length) continue;
      const byId = new Map(steps.map((s) => [s.id, s]));
      const total = Math.max(...steps.map((s) => s.start + s.dur)) - Math.min(...steps.map((s) => s.start));
      // Time is counted once: a step under another step of the same group is already inside it.
      const sumOf = (list, inGroup) => list.filter((s) => { for (let p = byId.get(s.parent); p; p = byId.get(p.parent)) if (p.at && inGroup(p.at)) return false; return true; }).reduce((sum, s) => sum + s.dur, 0);
      const ms = sumOf(mine, (x) => scope.has(x));
      const groups = new Map();
      for (const s of located) if (!scope.has(s.at)) { const g = liftTo(s.at); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s); }
      const others = [...groups].map(([g, list]) => sumOf(list, (x) => liftTo(x) === g));
      const slow = [...mine].sort((a, b) => b.dur - a.dur)[0];
      out.push({ id: t.id, name: t.name, kind: t.kind, kindName: KIND_NAMES[t.kind], measured: t.measured, steps: mine.map((s) => s.id), count: mine.length, of: steps.length, ms, totalMs: total, share: total > 0 ? ms / total : 0, rank: 1 + others.filter((v) => v > ms).length, among: others.length + 1, slowest: { id: slow.id, label: slow.label, ms: slow.dur }, touches: uniq(located.map((s) => liftTo(s.at))), source: t.source });
    }
    return out.sort((a, b) => (b.share || 0) - (a.share || 0));
  }

  /**
   * The dossier of one object: a few facts worth knowing first, one diagram across all its relations,
   * what passes through it, and what a change to it would reach. A part without data is null or empty.
   */
  function dossier(graph, key, list) {
    const all = list || claims(graph);
    const ix = index(graph);
    const { page, focus } = pageOf(graph, key);
    const self = ix.ent.get(page);
    if (!self) return null;
    const scope = objectScope(graph, page);
    const { up } = holders(graph);
    const mine = all.filter((c) => !c.partOf && c.targets.some((t) => scope.has(t)));
    const flagged = new Set(all.filter((c) => c.status !== "proved" && c.severity && c.severity !== "info").flatMap((c) => c.targets));
    const panorama = panoramaOf(graph, ix, page, scope, flagged);
    const onMap = new Set(panorama ? panorama.nodes.map((n) => n.id) : []);
    const above = new Set();
    for (let x = up.get(page), n = 0; x && n < 50; x = up.get(x), n++) above.add(x);
    const liftTo = (x) => (scope.has(x) ? page : liftOut(graph, ix, up, x, self, above, scope));
    const brief = (x, extra) => { const e = ix.ent.get(x); return { id: x, name: e.name, kind: e.kind, kindName: KIND_NAMES[e.kind] || e.kind, ...extra }; };

    const near = (dir) => {
      const m = new Map();
      for (const r of graph.relations || []) {
        if (STRUCTURAL.includes(r.kind) || (r.kind === "uses" && self.kind !== "package")) continue;
        const here = dir === "out" ? r.from : r.to, there = dir === "out" ? r.to : r.from;
        if (!scope.has(here) || scope.has(there) || !ix.ent.has(there)) continue;
        const to = liftTo(there);
        if (!m.has(to)) m.set(to, new Set());
        m.get(to).add(r.kind);
      }
      return m;
    };
    const users = near("in"), used = near("out");
    const isData = (x) => DATA_KINDS.includes(ix.ent.get(x).kind);
    const data = DATA_KINDS.includes(self.kind) ? [] : [...used].filter(([x]) => isData(x));
    const usesPlain = [...used].filter(([x]) => DATA_KINDS.includes(self.kind) || !isData(x));

    const reach = new Map();
    for (const x of impact(graph, page)) { const p = liftTo(x.id); if (p !== page && (!reach.has(p) || x.distance < reach.get(p))) reach.set(p, x.distance); }
    const rings = [];
    for (const [x, d] of [...reach].sort((a, b) => a[1] - b[1] || (ix.ent.get(a[0]).name < ix.ent.get(b[0]).name ? -1 : 1))) { if (!rings[d - 1]) rings[d - 1] = { distance: d, items: [] }; rings[d - 1].items.push(brief(x)); }

    const threads = threadsOf(graph, ix, scope, liftTo).map((t) => ({ ...t, touches: t.touches.filter((x) => onMap.has(x)) }));
    const runs = [];
    if (!["machine", "function"].includes(self.kind)) {
      for (const x of scope) {
        const e = ix.ent.get(x);
        if (!e || x === page) continue;
        if (e.kind === "machine" && kids(ix, x, "state").length) runs.push(brief(x, { can: simulator(graph, x).ok ? "可以点着走" : "有状态图", lens: "behaviour" }));
        if (e.kind === "function" && kids(ix, x, "step").length) runs.push(brief(x, { can: "有分支流程", lens: "behaviour" }));
      }
      for (const t of graph.tables || []) if (scope.has(bridge(graph).up.get(t.id))) runs.push({ id: t.id, name: t.name, kind: "rules", kindName: KIND_NAMES.rules, can: "规则表", lens: "behaviour" });
    }

    const files = [...scope].map((x) => ix.ent.get(x)).filter((e) => e && e.metrics);
    const sum = (k) => files.reduce((s, e) => s + (e.kind === "file" || e.id === page && !files.some((f) => f.kind === "file") ? e.metrics[k] || 0 : 0), 0);
    const together = new Map();
    for (const r of graph.relations || []) {
      if (r.kind !== "cochange" || scope.has(r.from) === scope.has(r.to)) continue;
      const there = scope.has(r.from) ? r.to : r.from;
      const n = (r.attrs || {}).count || 1;
      if (!together.has(there) || together.get(there).count < n) together.set(there, { count: n, declared: !!(r.attrs || {}).imports });
    }
    const heat = {
      loc: sum("loc"), churn: sum("churn"),
      hot: files.filter((e) => e.kind === "file" && e.metrics.churn > 0).sort((a, b) => b.metrics.churn * (b.metrics.complexity || 1) - a.metrics.churn * (a.metrics.complexity || 1)).slice(0, 3).map((e) => brief(e.id, { churn: e.metrics.churn, complexity: e.metrics.complexity || null })),
      together: [...together].sort((a, b) => b[1].count - a[1].count).slice(0, 3).map(([x, v]) => brief(x, v)),
    };

    const fns = [...scope].map((x) => ix.ent.get(x)).filter((e) => e && e.kind === "function" && e.metrics && e.metrics.complexity);
    const fileChurn = (e) => { const f = ix.ent.get(e.parent); return f && f.metrics && f.metrics.churn ? f.metrics.churn : 0; };
    const functions = fns.sort((a, b) => b.metrics.complexity - a.metrics.complexity).slice(0, 5).map((e) => brief(e.id, { complexity: e.metrics.complexity, depth: e.metrics.depth || 0, loc: e.metrics.loc || 0, churn: fileChurn(e), source: e.source }));
    const book = ledger(graph, all, scope);
    // Who stands guard: the tests that refer to it, what a coverage report says, and the rules no test pins.
    const verifies = relsOf(graph, ["verifies"]);
    const codeFiles = [...scope].map((x) => ix.ent.get(x)).filter((e) => e && e.kind === "file" && !(e.attrs || {}).test);
    const cov = codeFiles.filter((f) => f.metrics && f.metrics.coverage !== undefined);
    const ruled = mine.filter((c) => c.rule && c.status !== "unchecked");
    const trans = relsOf(graph, ["transition"]).filter((r) => scope.has(r.from) && scope.has(r.to));
    let guards = null;
    if ((verifies.length || cov.length) && (codeFiles.length || ruled.length || trans.length) && !(self.attrs || {}).auxiliary) {
      const by = new Map();
      for (const r of verifies) if (scope.has(r.to) && !scope.has(r.from) && ix.ent.has(r.from)) by.set(r.from, (by.get(r.from) || 0) + 1);
      const weight = cov.reduce((n, f) => n + (f.metrics.loc || 1), 0);
      const walked = new Set(verifies.flatMap((r) => (r.attrs || {}).transitions || []));
      guards = {
        count: by.size, tests: [...by].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([x, n]) => brief(x, { links: n, cases: (ix.ent.get(x).metrics || {}).cases || null, source: ix.ent.get(x).source })),
        coverage: cov.length ? cov.reduce((n, f) => n + f.metrics.coverage * (f.metrics.loc || 1), 0) / weight : null, report: cov.length ? (cov[0].attrs || {}).coverageFrom || null : null,
        unpinned: ruled.filter((c) => c.proof.level < 3).map((c) => ({ id: c.id, title: c.title, status: c.status })),
        transitions: trans.length ? { total: trans.length, walked: trans.filter((r) => walked.has(r.id)).length } : null,
      };
    }
    const pk = new Map();
    if (self.kind !== "package") for (const r of relsOf(graph, ["uses"])) {
      if (!scope.has(r.from) || !ix.ent.has(r.to)) continue;
      const v = pk.get(r.to) || { files: 0, count: 0 };
      v.files += 1; v.count += (r.attrs || {}).count || 1;
      pk.set(r.to, v);
    }
    const packages = [...pk].sort((a, b) => b[1].count - a[1].count).map(([x, v]) => brief(x, v));
    const facts = [];
    const fact = (text, tone, targets, open) => facts.push({ text, tone: tone || "", targets: (targets || []).filter((x) => onMap.has(x)), ...(open ? { open } : {}) });
    const bad = mine.filter((c) => c.status === "refuted" || (c.status === "inferred" && c.severity !== "info"));
    if (bad.length) fact(`${bad.length} 条结论指出它有问题${bad.some((c) => c.severity === "critical") ? "，其中有严重的" : ""}`, "bad");
    if (self.kind === "package") {
      const a = self.attrs || {};
      fact(`${a.dev ? "开发时" : "运行时"}依赖${a.version ? `，声明版本 ${a.version}` : ""}${a.declared === false ? "，清单里没有声明" : ""}${a.latest && a.latest !== a.version ? `，报告里的最新版本是 ${a.latest}` : ""}${a.advisory ? `，审计报告标为 ${a.advisory}` : ""}`, a.declared === false || a.advisory ? "warn" : "");
    }
    if (guards && codeFiles.length) fact(guards.count ? `${guards.count} 个测试文件引用它${guards.coverage !== null ? `，行覆盖 ${Math.round(guards.coverage * 100)}%` : ""}` : guards.coverage !== null ? `没有测试引用它，行覆盖 ${Math.round(guards.coverage * 100)}%` : "没有任何测试引用它", guards.count ? "" : "warn");
    if (guards && guards.unpinned.length) fact(`${guards.unpinned.length} 条规则没有测试钉住`, "warn");
    if (packages.length) fact(`直接用到 ${packages.length} 个库`, "");
    const total = reach.size;
    if (users.size || total) fact(users.size ? `被 ${users.size} 个对象直接用到${total > users.size ? `，改它一共波及 ${total} 个` : ""}` : `改它波及 ${total} 个对象`, total >= 8 ? "warn" : "", [...users.keys()]);
    else if (panorama) fact("图谱里没有任何对象用到它", "");
    if (usesPlain.length) fact(`用到 ${usesPlain.length} 个对象`, "", usesPlain.map(([x]) => x));
    if (data.length) { const w = data.filter(([, k]) => k.has("writes")).length; fact(`读写 ${data.length} 份数据${w ? `，其中写 ${w} 份` : ""}`, "", data.map(([x]) => x)); }
    const seenSlow = mine.filter((c) => c.detector === "repeated-call" && c.status === "refuted");
    const guessSlow = book.suspects.filter((c) => c.detector === "n-plus-one"), guessSquare = book.suspects.filter((c) => c.detector === "quadratic");
    if (seenSlow.length || guessSlow.length) fact(`${seenSlow.length ? `${seenSlow.length} 处重复查询已在请求里测到${seenSlow[0].gain ? `，${seenSlow[0].gain.text}` : ""}` : ""}${seenSlow.length && guessSlow.length ? "；另有 " : ""}${guessSlow.length ? `${guessSlow.length} 处疑似 N+1（没有实测）` : ""}`, seenSlow.length ? "bad" : "warn");
    if (guessSquare.length) fact(`${guessSquare.length} 个函数疑似 O(n²)，要看数据规模`, "");
    const timed = threads.find((t) => t.ms !== undefined);
    if (timed) fact(`「${timed.name}」有 ${Math.round(timed.share * 100)}% 的时间花在这里（${fmtMs(timed.ms)}${timed.measured ? "" : "，估计"}）`, timed.rank === 1 && timed.among > 1 ? "warn" : "", timed.touches, timed.id);
    const talk = threads.find((t) => t.ms === undefined);
    if (talk) fact(`参与「${talk.name}」的 ${talk.count} 步`, "", talk.touches, talk.id);
    if (runs.length) fact(`管着 ${runs.length} 块有行为模型的功能`, "", [], runs[0].id);
    if (heat.churn) fact(`近期改动 ${heat.churn} 次${heat.loc ? `，共 ${heat.loc} 行` : ""}`, "");
    const layer = ix.layer.get(self.layer);
    const located = bridge(graph).links.find((l) => l.from === page) || null;
    const home = ix.ent.get(up.get(page));
    if (home && facts.length < 7) fact(`位于${KIND_NAMES[home.kind] || ""} ${home.name}${located ? "（按文件路径推出）" : ""}`, "", [], pageOf(graph, home.id).page);

    const f = focus ? ix.ent.get(focus) : null;
    const count = (dir) => (graph.relations || []).filter((r) => !STRUCTURAL.includes(r.kind) && (dir === "in" ? r.to : r.from) === focus).length;
    return {
      id: page, name: self.name, kind: self.kind, kindName: KIND_NAMES[self.kind] || self.kind, source: self.source, origin: self.origin,
      layer: layer ? layer.name : null,
      located,
      functions, ledger: book, guards, packages: { total: packages.length, items: packages.slice(0, 8) },
      focus: f ? { ...brief(focus), source: f.source, metrics: f.metrics || null, note: f.note || null, usedBy: count("in"), uses: count("out"), onMap: onMap.has(focus), claims: all.filter((c) => !c.partOf && c.status !== "proved" && c.targets.includes(focus)).length } : null,
      facts: facts.slice(0, 7),
      panorama, threads, runs,
      impact: { total, rings: rings.filter(Boolean) },
      rules: mine.filter((c) => c.rule || c.paradigm).map((c) => ({ id: c.id, title: c.title, status: c.status, severity: c.severity, of: c.paradigmName || "规则" })),
      heat,
    };
  }

  const Atlas = {
    SCHEMA, SCHEMAS, ORDER, RECIPES, textWidth, index, validate, runDetectors, mergeFindings, tableGaps,
    parseExpr, checkInvariants, claims, toTLA, simulator, machineSlice,
    PARADIGMS, alignment, openParadigms, mergeParts,
    tree, lenses, home, lineage, locate, resolve, describe, impact, snapshot, diff,
    bridge, pageOf, pathOf, dossier, LEAF_KINDS, ledger, THRESHOLDS, UNITS, BASES,
    streams, STREAMS, PROOF, testPlan, runScenarios, acceptance,
    directory, objectScope, objectViews, projectObject, KIND_NAMES,
    available, scopes, project, elementIds, kindsIn, nodeSize,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = Atlas;
  else root.Atlas = Atlas;
})(typeof globalThis !== "undefined" ? globalThis : this);
