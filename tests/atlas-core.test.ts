import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import Atlas from "../atlas/lib/core.cjs";

const load = (name: string) =>
  JSON.parse(readFileSync(path.resolve(__dirname, "../atlas/examples", name), "utf8"));
const shopcore = load("shopcore.graph.json");
const zustand = load("zustand.graph.json");
const atlas = load("atlas.graph.json");
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("graph validation", () => {
  it("accepts every example graph", () => {
    expect(Atlas.validate(shopcore).errors).toEqual([]);
    expect(Atlas.validate(zustand).errors).toEqual([]);
    expect(Atlas.validate(atlas).errors).toEqual([]);
  });

  it("still accepts graphs written for the earlier schema versions", () => {
    for (const schema of ["atlas.graph/1", "atlas.graph/2"]) {
      const graph = clone(shopcore);
      graph.meta.schema = schema;
      delete graph.paradigms;
      expect(Atlas.validate(graph).errors).toEqual([]);
    }
  });

  it("rejects an entity without a source", () => {
    const graph = clone(shopcore);
    delete graph.entities[0].source;
    expect(Atlas.validate(graph).errors.join("\n")).toContain("缺少出处");
  });

  it("rejects a trace that does not say whether it was measured", () => {
    const graph = clone(shopcore);
    delete graph.traces[0].measured;
    expect(Atlas.validate(graph).errors.join("\n")).toContain("measured");
  });

  it("rejects a finding that points at something that does not exist", () => {
    const graph = clone(shopcore);
    graph.findings[0].targets = ["mod:does-not-exist"];
    expect(Atlas.validate(graph).errors.join("\n")).toContain("指向不存在的目标");
  });

  it("warns when a finding claims a detector that did not compute it", () => {
    const graph = clone(shopcore);
    graph.findings.push({ ...graph.findings[0], id: "f:made-up", detector: "cycle", targets: ["mod:db"] });
    expect(Atlas.validate(graph).warnings.join("\n")).toContain("f:made-up");
  });
});

describe("detectors on the shopcore graph", () => {
  const found = Atlas.runDetectors(shopcore);
  const hits = (detector: string) => found.filter((f) => f.detector === detector);
  const targetsOf = (detector: string) => hits(detector).flatMap((f) => f.targets);

  it("finds both dependency cycles", () => {
    expect(hits("cycle")).toHaveLength(2);
    expect(targetsOf("cycle")).toEqual(expect.arrayContaining(["mod:order-svc", "mod:payment-svc", "mod:pricing", "mod:promo-svc"]));
  });

  it("flags dependencies that leave the allowed layers, and only those", () => {
    expect(hits("layer").map((f) => f.targets[0]).sort()).toEqual(
      ["dep:admin-api>db", "dep:pricing>promo-svc", "on:Money>Stripe", "on:Order>OrderRepo", "on:PlaceOrder>Kafka"].sort(),
    );
  });

  it("finds the dead state and the unreachable state", () => {
    expect(hits("dead-state").map((f) => f.targets[0])).toEqual(["st:frozen"]);
    expect(hits("unreachable-state").map((f) => f.targets[0])).toEqual(["st:partial"]);
  });

  it("finds every undefined state and event combination", () => {
    expect(targetsOf("state-gap")).toEqual(
      expect.arrayContaining(["pair:st:cancelled|ev:pay-ok", "pair:st:paid|ev:pay-ok", "pair:st:shipped|ev:refund-req", "pair:st:refunding|ev:refund-fail"]),
    );
    expect(targetsOf("state-gap").filter((t) => t.startsWith("pair:st:frozen|"))).toHaveLength(12);
  });

  it("finds conflicting, duplicate and missing shipping rules", () => {
    expect(hits("rule-conflict").map((f) => f.targets.join("+")).sort()).toEqual(["rule:R3+rule:R5", "rule:R5+rule:R7"]);
    expect(hits("rule-duplicate").map((f) => f.targets.join("+"))).toEqual(["rule:R6+rule:R2"]);
    expect(targetsOf("rule-gap").sort()).toEqual(["gap:tb:shipping:否,否,是,*", "gap:tb:shipping:否,是,否,是"]);
  });

  it("finds the query repeated inside a loop and the slowest step", () => {
    // The parent step, its 12 repeated children, and the function whose loop causes them.
    expect(hits("repeated-call")[0]?.targets).toHaveLength(14);
    expect(hits("repeated-call")[0]?.targets).toContain("fn:checkStock");
    expect(hits("slow-step").map((f) => f.targets[0]).sort()).toEqual(["frame:intl", "span:gateway"]);
  });

  it("finds the foreign key without an index and the single point of failure", () => {
    expect(hits("fk-no-index").map((f) => f.targets[0])).toEqual(["ref:orders.user_id"]);
    expect(hits("spof").map((f) => f.targets[0])).toEqual(["svc:redis"]);
  });

  it("finds unprotected and orphaned routes", () => {
    expect(hits("route-guard").map((f) => f.targets[0]).sort()).toEqual(["route:/admin/refunds", "route:/checkout/pay", "route:/orders/$id/invoice"]);
    expect(hits("route-orphan").map((f) => f.targets[0])).toEqual(["route:/promo/2023-1111"]);
  });
});

describe("findings", () => {
  it("lays the agent's wording over the detector finding it annotates", () => {
    const merged = Atlas.mergeFindings(shopcore);
    const cycle = merged.find((f) => f.id === "f:dep:cycle");
    expect(cycle?.annotated).toBe(true);
    expect(cycle?.title).toBe("order-svc 与 payment-svc 互相依赖");
    expect(merged.some((f) => f.unconfirmed)).toBe(false);
  });

  it("does not report tests and examples as islands or hubs in a real repository", () => {
    const found = Atlas.runDetectors(zustand);
    expect(found.filter((f) => f.detector === "island" || f.detector === "hub")).toEqual([]);
  });
});

describe("projection", () => {
  it("offers a diagram only when the graph has the data for it", () => {
    const ready = (graph: unknown) => Object.keys(Atlas.RECIPES).filter((id) => Atlas.available(graph, id).state === "ready");
    expect(ready(shopcore)).toHaveLength(17);
    expect(ready(zustand).sort()).toEqual(["a-size", "dep-graph", "dep-matrix", "f-cochange", "flow", "hotspot"]);
    expect(Atlas.available(zustand, "state-graph").state).toBe("missing");
  });

  it("projects every available diagram of both graphs into something that carries targets", () => {
    for (const graph of [shopcore, zustand]) {
      for (const id of Object.keys(Atlas.RECIPES)) {
        if (Atlas.available(graph, id).state !== "ready") continue;
        const scopes = Atlas.scopes(graph, id);
        const diagram = Atlas.project(graph, id, scopes[0]?.id);
        expect(Atlas.elementIds(diagram).size, id).toBeGreaterThan(0);
      }
    }
  });

  it("projects the same state machine as a graph and as a state by event matrix", () => {
    const asGraph = Atlas.elementIds(Atlas.project(shopcore, "state-graph"));
    const asMatrix = Atlas.elementIds(Atlas.project(shopcore, "state-matrix"));
    expect(asGraph.has("st:frozen")).toBe(true);
    expect(asMatrix.has("st:frozen")).toBe(true);
    expect(asMatrix.has("pair:st:cancelled|ev:pay-ok")).toBe(true);
  });
});

describe("object directory and contextual projections", () => {
  it("lists every entity, trace and rule table from each project", () => {
    for (const graph of [shopcore, zustand, atlas]) {
      const ids = Atlas.directory(graph).items.map((x) => x.id).sort();
      const expected = [...graph.entities, ...(graph.traces || []), ...(graph.tables || []), ...(graph.invariants || []), ...(graph.paradigms || [])].map((x: { id: string }) => x.id).sort();
      expect(ids).toEqual(expected);
    }
  });

  it("keeps domains distinct from chart categories and never invents them", () => {
    expect(Atlas.directory(shopcore).groups.some((g) => g.kind === "domain")).toBe(false);
    const graph = clone(zustand);
    graph.entities.push({ id: "domain:core", kind: "domain", name: "Core", source: { file: "architecture.md" }, origin: "observed" });
    graph.relations.push({ id: "owns:src", kind: "contains", from: "domain:core", to: "mod:src", source: { file: "architecture.md" }, origin: "observed" });
    expect(Atlas.directory(graph).groups.find((g) => g.kind === "domain")?.items.map((x) => x.id)).toEqual(["domain:core"]);
    expect(Atlas.objectScope(graph, "domain:core").has("file:src/vanilla.ts")).toBe(true);
  });

  it("includes recursive descendants without looping on cyclic containment", () => {
    const graph = clone(zustand);
    graph.entities.push({ id: "child:nested", kind: "function", name: "nested", parent: "file:src/vanilla.ts" });
    graph.relations.push({ id: "cyclic:contains", kind: "contains", from: "child:nested", to: "mod:src" });
    expect(Atlas.objectScope(graph, "mod:src").has("child:nested")).toBe(true);
  });

  it("preserves boundary relationships and marks outside objects", () => {
    const result = Atlas.projectObject(shopcore, "mod:order-svc");
    const nodes = result.diagram['nodes'] as { id: string; external?: boolean }[];
    expect(nodes.find((n) => n.id === "mod:payment-svc")?.external).toBe(true);
    expect(nodes.find((n) => n.id === "mod:order-svc")?.external).toBe(false);
    expect(Atlas.elementIds(result.diagram).has("dep:order-svc>payment-svc")).toBe(true);
  });

  it("automatically chooses state, function, rule and trace views", () => {
    expect(Atlas.projectObject(shopcore, "sm:order").view).toBe("state-graph");
    expect(Atlas.projectObject(shopcore, "sm:order", "state-matrix").diagram.kind).toBe("grid");
    expect(Atlas.projectObject(zustand, "fn:persist.hydrate").view).toBe("flow");
    for (const t of shopcore.traces) {
      expect(Atlas.projectObject(shopcore, t.id).diagram.kind).toBe(t.kind === "interaction" ? "sequence" : t.kind === "request" ? "waterfall" : "flame");
    }
    expect(Atlas.projectObject(shopcore, "tb:shipping").view).toBe("decision");
  });

  it("retains isolated entities without inventing edges", () => {
    const graph = clone(zustand);
    graph.entities.push({ id: "lonely", kind: "event", name: "Lonely" });
    const result = Atlas.projectObject(graph, "lonely");
    expect(Atlas.elementIds(result.diagram).has("lonely")).toBe(true);
    expect(result.diagram['edges']).toEqual([]);
  });

  it("opens every collected object in both projects with its own target retained", () => {
    for (const graph of [shopcore, zustand]) {
      for (const item of Atlas.directory(graph).items) {
        const result = Atlas.projectObject(graph, item.id);
        expect(result.item?.id).toBe(item.id);
        expect(result.targets, item.id).toContain(item.id);
        expect(Atlas.elementIds(result.diagram).size, item.id).toBeGreaterThan(0);
      }
    }
  });
});

describe("rules", () => {
  const src = { file: "src/door.ts", line: 1 };
  const base = { source: src, origin: "observed" };
  /** A door that counts how often it was opened; it can be opened at most `max` times. */
  const door = (max: number, invariants: unknown[]) => ({
    meta: { schema: "atlas.graph/2", project: "door" },
    entities: [
      { id: "m", kind: "machine", name: "门", attrs: { vars: [{ name: "n", values: Array.from({ length: max + 1 }, (_, i) => i), init: 0 }] }, ...base },
      { id: "closed", kind: "state", name: "关", parent: "m", attrs: { initial: true }, ...base },
      { id: "open", kind: "state", name: "开", parent: "m", ...base },
      { id: "broken", kind: "state", name: "坏了", parent: "m", ...base },
    ],
    relations: [
      { id: "t:open", kind: "transition", from: "closed", to: "open", label: "开门", attrs: { guard: `n < ${max}`, effect: { n: "n + 1" } }, ...base },
      { id: "t:close", kind: "transition", from: "open", to: "closed", label: "关门", ...base },
      { id: "t:break", kind: "transition", from: "open", to: "broken", label: "撞坏", attrs: { guard: "n >= 2" }, ...base },
    ],
    invariants,
  });
  const rule = (id: string, kind: string, expr?: string) => ({ id, name: id, kind, scope: "m", ...(expr ? { expr } : {}), ...base });
  const result = (graph: unknown, id: string, opt?: { limit?: number }) => Atlas.checkInvariants(graph, opt).find((r) => r.id === id);

  it("proves a rule that holds in every reachable case", () => {
    const graph = door(3, [rule("bounded", "safety", "n <= 3"), rule("open-counted", "safety", "state == '开' => n >= 1")]);
    expect(Atlas.validate(graph).errors).toEqual([]);
    expect(result(graph, "bounded")?.status).toBe("proved");
    expect(result(graph, "open-counted")?.status).toBe("proved");
  });

  it("refutes a broken rule with the shortest path to the violation", () => {
    const graph = door(3, [rule("never-twice", "safety", "n < 2")]);
    const found = result(graph, "never-twice");
    expect(found?.status).toBe("refuted");
    expect(found?.counterexample?.map((s) => s.name)).toEqual(["关", "开", "关", "开"]);
    expect(found?.counterexample?.map((s) => s.vars["n"])).toEqual([0, 1, 1, 2]);
    expect(found?.counterexample?.[1]?.via).toBe("t:open");
  });

  it("finds a state the machine gets stuck in, and one from which it can never finish", () => {
    const graph = door(3, [rule("no-stuck", "deadlock"), rule("can-close", "liveness", "state == '关'")]);
    expect(result(graph, "no-stuck")?.counterexample?.at(-1)?.name).toBe("坏了");
    expect(result(graph, "can-close")?.status).toBe("refuted");
    expect(result(graph, "can-close")?.counterexample?.at(-1)?.name).toBe("坏了");
  });

  it("respects guards: a transition whose condition never holds is not taken", () => {
    const graph = door(1, [rule("never-broken", "safety", "state != '坏了'")]);
    expect(result(graph, "never-broken")?.status).toBe("proved");
  });

  it("reports unchecked, never proved, when the limit is hit or a variable is not declared", () => {
    const graph = door(50, [rule("bounded", "safety", "n <= 50"), rule("ghost", "safety", "tickets <= 1"), rule("prose", "safety")]);
    const cut = result(graph, "bounded", { limit: 10 });
    expect(cut?.status).toBe("unchecked");
    expect(cut?.reason).toContain("未穷尽");
    expect(result(graph, "bounded")?.status).toBe("proved");
    expect(result(graph, "ghost")?.status).toBe("unchecked");
    expect(result(graph, "ghost")?.reason).toContain("tickets");
    expect(result(graph, "prose")?.status).toBe("unchecked");
  });

  it("reports a variable that leaves its declared range as a counterexample", () => {
    const graph = door(3, []);
    (graph.relations[0] as { attrs?: unknown }).attrs = { effect: { n: "n + 1" } };
    const out = Atlas.checkInvariants(graph).find((r) => r.id === "type:m");
    expect(out?.status).toBe("refuted");
    expect(out?.counterexample?.at(-1)?.vars["n"]).toBe(4);
  });

  it("rejects a rule without a source, with an unknown kind or with an expression that does not parse", () => {
    const bad = door(3, [{ id: "a", name: "a", kind: "safety", scope: "m", expr: "n <", origin: "observed" }, { ...rule("b", "sometimes", "n < 1") }]);
    const errors = Atlas.validate(bad).errors.join("\n");
    expect(errors).toContain("缺少出处");
    expect(errors).toContain("不完整");
    expect(errors).toContain("kind 必须是");
  });

  it("checks the shopcore order machine: two proved, two refuted, one unchecked", () => {
    const rules = Atlas.claims(shopcore).filter((c) => c.rule);
    const by = (status: string) => rules.filter((c) => c.status === status).map((c) => c.id).sort();
    expect(by("proved")).toEqual(["inv:order:pay-before-ship", "inv:order:refund-not-shipped"]);
    expect(by("refuted")).toEqual(["inv:order:always-ends", "inv:order:cancel-frees-stock"]);
    expect(by("unchecked")).toEqual(["inv:order:charge-once"]);
    const stuck = rules.find((c) => c.id === "inv:order:always-ends");
    expect(stuck?.counterexample?.map((s) => s.name)).toEqual(["待支付", "已支付", "风控冻结"]);
    expect(stuck?.targets).toEqual(expect.arrayContaining(["sm:order", "st:frozen", "tr:paid>frozen:risk"]));
  });

  it("gives every finding a status and keeps graphs without rules working", () => {
    const all = Atlas.claims(zustand);
    expect(all.some((c) => c.rule)).toBe(false);
    expect(all.every((c) => ["refuted", "inferred", "unchecked"].includes(c.status))).toBe(true);
    expect(Atlas.claims(shopcore).find((c) => c.id === "f:dep:cycle")?.status).toBe("refuted");
  });

  it("lists rules in the directory and shows them on the machine they constrain", () => {
    expect(Atlas.directory(shopcore).items.filter((i) => i.category === "invariant")).toHaveLength(5);
    const shown = Atlas.projectObject(shopcore, "inv:order:always-ends");
    expect(shown.view).toBe("state-graph");
    expect(Atlas.elementIds(shown.diagram).has("st:frozen")).toBe(true);
  });

  it("exports the machine and its rules as a TLA+ module", () => {
    const tla = Atlas.toTLA(shopcore, "sm:order");
    expect(tla).toMatch(/^---- MODULE sm_order ----/);
    expect(tla).toContain("VARIABLES state, paid, stock_held, shipped");
    expect(tla).toContain("/\\ paid' = TRUE");
    expect(tla).toContain('Inv3 == ((state = "已取消") => ~(stock_held))');
    expect(tla).toContain("PROPERTY Live4");
    expect(tla.trimEnd().endsWith("====")).toBe(true);
    expect(() => Atlas.toTLA(shopcore, "mod:db")).toThrow();
  });
});

describe("paradigm alignment", () => {
  const src = { file: "pipeline/README.md", line: 1 };
  const base = { source: src, origin: "observed" };
  const all = ["meta", "entities", "rules"];
  /** collect -> raw -> merge -> graph -> build -> page, the way a medallion pipeline should look. */
  const pipeline = () => ({
    meta: { schema: "atlas.graph/3", project: "pipeline" },
    entities: [
      { id: "collect", kind: "file", name: "collect", ...base },
      { id: "raw", kind: "dataset", name: "raw.json", attrs: { sections: all }, ...base },
      { id: "merge", kind: "file", name: "merge", ...base },
      { id: "graph", kind: "dataset", name: "graph.json", attrs: { lineage: true }, ...base },
      { id: "build", kind: "file", name: "build", ...base },
      { id: "page", kind: "dataset", name: "page.html", attrs: { lineage: true }, ...base },
    ] as { id: string; kind: string; name: string; attrs?: Record<string, unknown> }[],
    relations: [
      { id: "w1", kind: "writes", from: "collect", to: "raw", ...base },
      { id: "r1", kind: "reads", from: "merge", to: "raw", attrs: { sections: all }, ...base },
      { id: "w2", kind: "writes", from: "merge", to: "graph", attrs: { validated: true, overwrite: "reported" }, ...base },
      { id: "r2", kind: "reads", from: "build", to: "graph", ...base },
      { id: "w3", kind: "writes", from: "build", to: "page", ...base },
    ] as { id: string; kind: string; from: string; to: string; attrs?: Record<string, unknown> }[],
    paradigms: [{ id: "pd", paradigm: "medallion", roles: { bronze: ["collect", "raw"], silver: ["merge", "graph"], gold: ["build", "page"] }, ...base }],
  });
  const statuses = (graph: unknown) => Object.fromEntries((Atlas.alignment(graph)[0]?.rules ?? []).map((r) => [r.rule, r.status]));
  const rel = (graph: ReturnType<typeof pipeline>, id: string) => graph.relations.find((r) => r.id === id)!;

  it("reports a medallion pipeline as aligned on every rule when data only flows bronze, silver, gold", () => {
    const graph = pipeline();
    expect(Atlas.validate(graph)).toEqual({ errors: [], warnings: [] });
    expect(statuses(graph)).toEqual({ forward: "proved", "no-skip": "proved", gate: "proved", lineage: "proved", "no-drop": "proved", "no-overwrite": "proved" });
  });

  it("refutes gold reading bronze directly and gold writing back to silver, naming the flow", () => {
    const graph = pipeline();
    graph.relations.push({ id: "r3", kind: "reads", from: "build", to: "raw", ...base }, { id: "w4", kind: "writes", from: "build", to: "graph", attrs: { validated: true, overwrite: "never" }, ...base });
    const rules = Atlas.alignment(graph)[0]!.rules;
    const skip = rules.find((r) => r.rule === "no-skip")!;
    expect(skip.status).toBe("refuted");
    expect(skip.hits.map((h) => h.targets[0])).toEqual(["r3"]);
    const forward = rules.find((r) => r.rule === "forward")!;
    expect(forward.status).toBe("refuted");
    expect(forward.hits.map((h) => h.targets[0])).toEqual(["w4"]);
  });

  it("refutes a silver layer that skips validation, forgets its inputs, drops a section or silently overwrites", () => {
    const graph = pipeline();
    rel(graph, "w2").attrs = { validated: false, overwrite: "silent" };
    rel(graph, "r1").attrs = { sections: ["meta", "entities"] };
    graph.entities.find((e) => e.id === "graph")!.attrs = { lineage: false };
    expect(statuses(graph)).toMatchObject({ gate: "refuted", lineage: "refuted", "no-drop": "refuted", "no-overwrite": "refuted", forward: "proved" });
    const drop = Atlas.alignment(graph)[0]!.rules.find((r) => r.rule === "no-drop")!;
    expect(drop.hits[0]!.text).toContain("rules");
  });

  it("says unchecked, never aligned, when the facts a rule needs were not collected", () => {
    const graph = pipeline();
    delete rel(graph, "w2").attrs;
    delete rel(graph, "r1").attrs;
    expect(statuses(graph)).toMatchObject({ gate: "unchecked", "no-drop": "unchecked", "no-overwrite": "unchecked", forward: "proved" });
    expect(Atlas.validate(graph).warnings.join("\n")).toContain("未检查");
    graph.relations = [];
    expect(Object.values(statuses(graph))).toEqual(Array(6).fill("unchecked"));
  });

  const layers = (allow: boolean) => ({
    meta: { schema: "atlas.graph/3", project: "layers" },
    layers: [
      { id: "l:ui", name: "界面", scheme: "app", order: 0, ...(allow ? { allow: ["l:biz"] } : {}) },
      { id: "l:biz", name: "业务", scheme: "app", order: 1, ...(allow ? { allow: ["l:db"] } : {}) },
      { id: "l:db", name: "存储", scheme: "app", order: 2, ...(allow ? { allow: [] } : {}) },
    ],
    entities: [
      { id: "ui", kind: "module", name: "ui", layer: "l:ui", ...base },
      { id: "biz", kind: "module", name: "biz", layer: "l:biz", ...base },
      { id: "db", kind: "module", name: "db", layer: "l:db", ...base },
      { id: "ui/page", kind: "file", name: "page", parent: "ui", ...base },
      { id: "db/sql", kind: "file", name: "sql", parent: "db", ...base },
    ],
    relations: [
      { id: "d1", kind: "depends", from: "ui", to: "biz", ...base },
      { id: "d2", kind: "depends", from: "biz", to: "db", ...base },
    ],
    paradigms: [{ id: "pd", paradigm: "layered", scheme: "app", ...base }],
  });

  it("checks layering: down only, no skipping a declared layer, no cycles", () => {
    const graph = layers(true);
    expect(statuses(graph)).toEqual({ down: "proved", "no-skip": "proved", acyclic: "proved" });
    graph.relations.push({ id: "up", kind: "depends", from: "db", to: "biz", ...base });
    expect(statuses(graph)).toEqual({ down: "refuted", "no-skip": "proved", acyclic: "refuted" });
  });

  it("counts a dependency between files for the modules that hold them", () => {
    const graph = layers(true);
    graph.relations.push({ id: "skip", kind: "depends", from: "ui/page", to: "db/sql", ...base });
    const skip = Atlas.alignment(graph)[0]!.rules.find((r) => r.rule === "no-skip")!;
    expect(skip.status).toBe("refuted");
    expect(skip.hits[0]!.targets).toEqual(expect.arrayContaining(["skip", "ui", "db"]));
  });

  it("leaves skipping unchecked when the project never said which layers may be used", () => {
    const graph = layers(false);
    graph.relations.push({ id: "skip", kind: "depends", from: "ui", to: "db", ...base });
    expect(statuses(graph)).toEqual({ down: "proved", "no-skip": "unchecked", acyclic: "proved" });
  });

  it("checks the onion: the core knows no outer ring", () => {
    const graph = layers(false);
    graph.paradigms[0]!.paradigm = "onion";
    expect(statuses(graph)).toMatchObject({ core: "refuted", inward: "refuted" });
    graph.relations = [
      { id: "d1", kind: "depends", from: "biz", to: "ui", ...base },
      { id: "d2", kind: "depends", from: "db", to: "biz", ...base },
    ];
    expect(statuses(graph)).toMatchObject({ core: "proved", inward: "proved", acyclic: "proved" });
  });

  it("judges only what was declared and offers the rest", () => {
    expect(Atlas.alignment(zustand)).toEqual([]);
    expect(Atlas.claims(zustand).some((c) => c.paradigm)).toBe(false);
    expect(Atlas.openParadigms(zustand).map((p) => p.id)).toEqual(["layered"]);
    expect(Atlas.openParadigms(shopcore)).toEqual([]);
  });

  it("rejects a declaration with an unknown paradigm, role or member, or without a source", () => {
    const bad = (change: (p: Record<string, unknown>) => void) => {
      const graph = pipeline();
      change(graph.paradigms[0] as unknown as Record<string, unknown>);
      return Atlas.validate(graph).errors.join("\n");
    };
    expect(bad((p) => { p["paradigm"] = "microservices"; })).toContain("paradigm 必须是");
    expect(bad((p) => { p["roles"] = { platinum: ["build"] }; })).toContain("platinum");
    expect(bad((p) => { p["roles"] = { gold: ["nowhere"] }; })).toContain("不存在的实体");
    expect(bad((p) => { delete p["source"]; })).toContain("缺少出处");
    expect(bad((p) => { delete p["roles"]; })).toContain("需要 roles");
  });

  it("checks shopcore against the paradigms it declares", () => {
    const byId = Object.fromEntries(Atlas.alignment(shopcore).flatMap((a) => a.rules).map((r) => [r.id, r.status]));
    expect(byId).toEqual({
      "pd:layered:down": "refuted", "pd:layered:no-skip": "refuted", "pd:layered:acyclic": "refuted",
      "pd:onion:core": "refuted", "pd:onion:inward": "refuted", "pd:onion:through": "proved", "pd:onion:acyclic": "proved",
      "pd:order-machine:ends": "proved", "pd:order-machine:reach": "refuted", "pd:order-machine:total": "refuted", "pd:order-machine:ruled": "refuted",
    });
  });

  it("lists a detector finding under the paradigm rule it is an instance of, not beside it", () => {
    const all = Atlas.claims(shopcore);
    expect(all.find((c) => c.id === "f:dep:cycle")?.partOf).toBe("pd:layered:acyclic");
    expect(all.find((c) => c.id === "pd:layered:acyclic")?.parts).toContain("f:dep:cycle");
    expect(all.filter((c) => ["layer", "cycle"].includes(String((c as { detector?: string }).detector)) && !c.partOf)).toEqual([]);
    const plain = clone(shopcore);
    delete plain.paradigms;
    expect(Atlas.claims(plain).some((c) => c.partOf)).toBe(false);
  });

  it("finds Atlas itself aligned with the medallion architecture, and catches each of the gaps it used to have", () => {
    expect(Atlas.alignment(atlas)[0]!.rules.map((r) => r.status)).toEqual(Array(6).fill("proved"));
    const before = clone(atlas);
    const write = before.relations.find((r: { id: string }) => r.id === "w:merge>graph");
    write.attrs = { validated: false, overwrite: "silent" };
    before.relations.find((r: { id: string }) => r.id === "r:merge<agent").attrs.sections = ["meta", "layers", "entities", "relations", "traces", "tables", "findings"];
    before.entities.find((e: { id: string }) => e.id === "data:graph").attrs.lineage = false;
    const rules = Atlas.alignment(before)[0]!.rules;
    expect(Object.fromEntries(rules.map((r) => [r.rule, r.status]))).toEqual({ forward: "proved", "no-skip": "proved", gate: "refuted", lineage: "refuted", "no-drop": "refuted", "no-overwrite": "refuted" });
    expect(rules.find((r) => r.rule === "no-drop")!.hits[0]!.text).toContain("invariants、paradigms");
  });

  it("shows a paradigm as its members in one band per role, and a machine paradigm on the machine", () => {
    expect(Atlas.directory(shopcore).items.filter((i) => i.category === "paradigm").map((i) => i.name)).toEqual(["分层架构", "洋葱 / 六边形", "状态机规范"]);
    const shown = Atlas.projectObject(atlas, "pd:medallion");
    expect((shown.diagram["bands"] as { label: string }[]).map((b) => b.label)).toEqual(["铜 · 原始采集", "银 · 校验统一", "金 · 给人看的结论"]);
    expect(Atlas.elementIds(shown.diagram).has("w:merge>graph")).toBe(true);
    const machine = Atlas.projectObject(shopcore, "pd:order-machine");
    expect(machine.view).toBe("state-graph");
    expect(machine.targets).toContain("pd:order-machine");
  });
});

describe("merging fragments (bronze to silver)", () => {
  const src = { file: "a.ts" };
  const collected = { meta: { collector: "collect.cjs", commit: "abc" }, entities: [{ id: "f", kind: "file", name: "a.ts", metrics: { loc: 120, churn: 7 }, source: src, origin: "observed" }, { id: "m", kind: "machine", name: "机", source: src, origin: "observed" }] };
  const agent = {
    meta: { project: "demo" },
    entities: [{ id: "f", metrics: { loc: 5, owners: 2 }, attrs: { test: true }, origin: "inferred" }],
    invariants: [{ id: "inv", name: "规则", kind: "deadlock", scope: "m", source: src, origin: "observed" }],
    paradigms: [{ id: "pd", paradigm: "machine", roles: { machine: ["m"] }, source: src, origin: "observed" }],
  };
  const merged = Atlas.mergeParts([{ name: "collected.json", digest: "d1", graph: collected }, { name: "agent.json", graph: agent }]);

  it("carries every section over, rules and paradigms included", () => {
    expect(merged.invariants.map((v: { id: string }) => v.id)).toEqual(["inv"]);
    expect(merged.paradigms.map((p: { id: string }) => p.id)).toEqual(["pd"]);
    expect(Atlas.validate(merged).errors).toEqual([]);
  });

  it("records which fragments the graph was built from", () => {
    expect(merged.meta.inputs).toEqual([{ file: "collected.json", by: "collect.cjs", items: 2, digest: "d1" }, { file: "agent.json", by: "agent", items: 3 }]);
    expect(merged.meta.collector).toBeUndefined();
    expect(merged.meta).toMatchObject({ project: "demo", commit: "abc", schema: Atlas.SCHEMA });
  });

  it("keeps what a script measured when the agent's fragment disagrees, and reports the conflict", () => {
    const file = merged.entities.find((e: { id: string }) => e.id === "f");
    expect(file.metrics).toEqual({ loc: 120, churn: 7, owners: 2 });
    expect(file.origin).toBe("observed");
    expect(file.attrs).toEqual({ test: true });
    expect(merged.meta.conflicts.map((c: { field: string }) => c.field).sort()).toEqual(["metrics.loc", "origin"]);
    expect(Atlas.validate(merged).warnings.join("\n")).toContain("已保留实测值");
  });

  it("lets a later fragment refine what an agent wrote", () => {
    const again = Atlas.mergeParts([{ name: "a.json", graph: agent }, { name: "b.json", graph: { invariants: [{ id: "inv", name: "改过的规则" }] } }]);
    expect(again.invariants[0].name).toBe("改过的规则");
    expect(again.meta.conflicts).toBeUndefined();
  });
});

describe("simulation", () => {
  const sim = () => {
    const s = Atlas.simulator(shopcore, "sm:order");
    if (!s.ok) throw new Error(s.reason);
    return s;
  };

  it("starts at the initial state and offers exactly the actions that leave it", () => {
    const s = sim();
    expect(s.current().name).toBe("待支付");
    expect(s.current().vars).toEqual({ paid: false, stock_held: true, shipped: false });
    expect(s.actions().map((a) => [a.label, a.enabled])).toEqual([["支付成功", true], ["用户取消", true], ["支付超时", true]]);
  });

  it("applies what a step changes and shows the rule it breaks: a timed-out order still holds stock", () => {
    const s = sim();
    expect(s.step("tr:created>cancelled:user-cancel")).toEqual({ ok: true });
    expect(s.current().vars["stock_held"]).toBe(false);
    expect(s.violations()).toEqual([]);
    s.reset();
    s.step("tr:created>cancelled:pay-timeout");
    expect(s.current().name).toBe("已取消");
    expect(s.violations().map((v) => v.id)).toEqual(["inv:order:cancel-frees-stock"]);
    expect(s.status()).toEqual({ final: true, stuck: false });
  });

  it("refuses an action whose precondition does not hold and says which one", () => {
    const graph = clone(shopcore);
    graph.relations.find((r: { id: string }) => r.id === "tr:created>paid:pay-ok").attrs.guard = "shipped";
    const s = Atlas.simulator(graph, "sm:order");
    if (!s.ok) throw new Error(s.reason);
    expect(s.actions().find((a) => a.label === "支付成功")).toMatchObject({ enabled: false, guard: "shipped" });
    expect(s.step("tr:created>paid:pay-ok")).toEqual({ ok: false, reason: "前提不满足：shipped" });
    expect(s.step("tr:paid>packing:pack").ok).toBe(false);
    expect(s.history()).toHaveLength(1);
  });

  it("steps back, forward and from the start", () => {
    const s = sim();
    s.step("tr:created>paid:pay-ok");
    s.step("tr:paid>packing:pack");
    expect(s.back()).toBe(true);
    expect(s.current().name).toBe("已支付");
    expect(s.ahead()).toBe(1);
    expect(s.forward()).toBe(true);
    expect(s.current().name).toBe("备货中");
    s.back();
    s.step("tr:paid>frozen:risk");
    expect(s.ahead()).toBe(0);
    expect(s.status()).toEqual({ final: false, stuck: true });
    s.reset();
    expect(s.history()).toHaveLength(1);
    expect(s.back()).toBe(false);
  });

  it("loads a counterexample and lets the run continue from it", () => {
    const s = sim();
    const stuck = Atlas.claims(shopcore).find((c) => c.id === "inv:order:always-ends")!;
    s.load(stuck.counterexample!);
    expect(s.history().map((st) => st.name)).toEqual(["待支付", "已支付", "风控冻结"]);
    s.back();
    expect(s.step("tr:paid>packing:pack")).toEqual({ ok: true });
    expect(s.history().map((st) => st.name)).toEqual(["待支付", "已支付", "备货中"]);
  });

  it("says there is nothing to simulate rather than making a model up", () => {
    expect(Atlas.simulator(zustand, "mod:src")).toMatchObject({ ok: false });
    const graph = clone(shopcore);
    graph.entities.find((e: { id: string }) => e.id === "sm:order").attrs.vars = [];
    const s = Atlas.simulator(graph, "sm:order");
    expect(s.ok).toBe(false);
    expect(s.ok ? "" : s.reason).toContain("没有声明的变量");
  });

  it("cuts one machine out as a graph of its own for a standalone prototype", () => {
    const slice = Atlas.machineSlice(shopcore, "sm:order");
    expect(Atlas.validate(slice).errors).toEqual([]);
    expect(slice.meta.solo).toBe("sm:order");
    expect(new Set(slice.entities.map((e: { kind: string }) => e.kind))).toEqual(new Set(["machine", "state", "event"]));
    expect(slice.invariants).toHaveLength(5);
    expect(slice.paradigms.map((p: { id: string }) => p.id)).toEqual(["pd:order-machine"]);
    expect(Atlas.simulator(slice, "sm:order").ok).toBe(true);
    expect(Atlas.checkInvariants(slice).map((r) => r.status)).toEqual(Atlas.checkInvariants(shopcore).map((r) => r.status));
    expect(() => Atlas.machineSlice(shopcore, "mod:db")).toThrow();
  });
});

describe("the desktop: tree, lenses, panorama, lineage", () => {
  it("puts every entity, trace and rule table in the tree exactly once", () => {
    for (const graph of [shopcore, zustand, atlas]) {
      const t = Atlas.tree(graph);
      const ids: string[] = [];
      const walk = (n: { id: string; children: unknown[] }) => { ids.push(n.id); (n.children as { id: string; children: unknown[] }[]).forEach(walk); };
      t.roots.forEach(walk);
      t.loose.forEach((g) => g.items.forEach(walk));
      const expected = [...graph.entities, ...(graph.traces || []), ...(graph.tables || [])].map((x: { id: string }) => x.id);
      expect(ids.sort()).toEqual(expected.sort());
    }
    expect(Atlas.tree(shopcore).roots.every((n) => n.kind === "module")).toBe(true);
  });

  it("offers lenses by the question they answer and leaves out the ones without data", () => {
    const ids = (id?: string) => Atlas.lenses(shopcore, id).map((l) => `${l.id}${l.default ? "*" : ""}:${l.views.map((v) => v.id).join("+")}`);
    expect(ids()).toEqual(["overview*:", "structure:relations+hotspot"]);
    // The machine is connected to nothing but its module, so its page is how it runs.
    expect(ids("sm:order")).toEqual(["behaviour*:state-graph+state-matrix"]);
    expect(Atlas.lenses(zustand, "fn:persist.hydrate").map((l) => l.id)).toEqual(["behaviour"]);
    expect(ids("pd:layered")).toEqual(["structure*:roles"]);
    expect(ids("inv:order:always-ends")).toEqual(["behaviour*:state-graph"]);
    // An object has one page, its dossier, instead of one thin diagram per kind of relation.
    expect(ids("mod:order-svc")).toEqual(["overview*:"]);
    expect(Atlas.lenses(zustand, "mod:src/middleware").map((l) => l.id)).toEqual(["overview"]);
  });

  it("maps a project as its modules, sized by code and coloured by the worst problem on each", () => {
    const h = Atlas.home(zustand);
    expect(h.sized).toBe(true);
    const tile = h.tiles.find((t) => t.id === "mod:src/middleware")!;
    expect(tile).toMatchObject({ severity: "critical", size: zustand.entities.find((e: { id: string }) => e.id === "mod:src/middleware").metrics.loc });
    // Tests and examples are left to the tree so they cannot drown the product code.
    expect(h.tiles.some((t) => t.id === "mod:tests")).toBe(false);
    expect(h.hidden).toBe(zustand.entities.filter((e: { kind: string; attrs?: { auxiliary?: boolean } }) => e.kind === "module" && e.attrs?.auxiliary).length);
    for (const t of h.tiles) expect(t.x >= 0 && t.y >= 0 && t.x + t.w <= h.width + 0.01 && t.y + t.h <= h.height + 0.01).toBe(true);
  });

  it("summarises shopcore: counts, the first things to look at, and what can be run", () => {
    const h = Atlas.home(shopcore);
    expect(h.tiles).toHaveLength(15);
    expect(h.frames.map((f) => f.label).sort()).toEqual(["业务层", "基础设施层", "接口层", "领域层"]);
    expect(h.numbers.rules).toEqual({ proved: 2, refuted: 2, unchecked: 1 });
    expect(h.numbers.paradigms).toEqual({ proved: 3, refuted: 8, unchecked: 0 });
    expect(h.start.map((c) => c.at)).toEqual(["inv:order:cancel-frees-stock", "inv:order:always-ends", "pd:layered"]);
    expect(h.runnable).toEqual([{ id: "sm:order", name: "订单状态机" }]);
    expect(h.change).toBeNull();
  });

  it("locates every conclusion on something that can be opened", () => {
    const items = new Set(Atlas.directory(shopcore).items.map((x) => x.id));
    for (const c of Atlas.claims(shopcore)) expect(items.has(String(Atlas.locate(shopcore, c)))).toBe(true);
    const dead = Atlas.claims(shopcore).find((c) => c.id === "f:sm:dead")!;
    expect(Atlas.locate(shopcore, dead)).toBe("sm:order");
  });

  it("reports where a graph comes from as bronze, silver and gold", () => {
    const [bronze, silver, gold] = Atlas.lineage(zustand);
    expect(bronze).toMatchObject({ id: "bronze", state: "ok" });
    expect(bronze!.lines.join("\n")).toContain("zustand.collected.json");
    expect(bronze!.lines.join("\n")).toContain("zustand.agent.json");
    expect(silver).toMatchObject({ id: "silver", state: "ok" });
    expect(gold!.lines[0]).toBe(`共 ${Atlas.claims(zustand).length} 条结论`);
    // A graph that does not say what it was built from is not presented as trustworthy.
    expect(Atlas.lineage(shopcore)[0]!.state).toBe("unknown");
    const dirty = clone(zustand);
    dirty.meta.dirty = true;
    dirty.meta.conflicts = [{ id: "file:a", field: "metrics.loc", kept: 1, rejected: 2, from: "agent.json" }];
    expect(Atlas.lineage(dirty).map((t) => t.state)).toEqual(["warn", "warn", "ok"]);
  });
});

describe("asking the graph", () => {
  it("finds an object by id or by the file it was read from", () => {
    expect(Atlas.resolve(shopcore, "mod:db")).toBe("mod:db");
    expect(Atlas.resolve(shopcore, "src/order-domain/state-machine.ts")).toBe("sm:order");
    expect(Atlas.resolve(zustand, "./src/middleware/persist.ts")).toBe("file:src/middleware/persist.ts");
    expect(Atlas.resolve(shopcore, "nowhere.ts")).toBeNull();
  });

  it("describes an object: where it sits, what it uses, who uses it, what holds for it", () => {
    const d = Atlas.describe(shopcore, "mod:order-svc")!;
    expect(d).toMatchObject({ kind: "module", layer: "业务层", roles: [{ paradigm: "分层架构", role: "业务层" }] });
    expect(d.uses.filter((u) => u.kind === "module").map((u) => u.id).sort()).toEqual(["mod:inventory", "mod:order-domain", "mod:payment-svc", "mod:promo-svc", "mod:utils"]);
    expect(d.usedBy.filter((u) => u.kind === "module").map((u) => u.id).sort()).toEqual(["mod:admin-api", "mod:order-api", "mod:payment-svc"]);
    expect(d.uses.every((u) => !!u.source.file)).toBe(true);
    expect(d.claims.some((c) => c.id === "pd:layered:acyclic" && c.status === "refuted")).toBe(true);
    expect(d.model).toBeNull();
    expect(Atlas.describe(shopcore, "nope")).toBeNull();
  });

  it("gives the model of a machine: states, variables and guarded actions", () => {
    const m = Atlas.describe(shopcore, "sm:order")!.model!;
    expect(m.states.filter((s) => s.initial).map((s) => s.name)).toEqual(["待支付"]);
    expect(m.vars.map((v) => v.name)).toEqual(["paid", "stock_held", "shipped"]);
    expect(m.actions.find((a) => a.label === "发货")).toMatchObject({ from: "备货中", to: "已发货", guard: "paid", effect: { shipped: true, stock_held: false } });
  });

  it("lists who a change reaches, nearest first", () => {
    const hit = Atlas.impact(shopcore, "mod:db");
    expect(hit.filter((x) => x.distance === 1 && x.kind === "module").map((x) => x.id).sort()).toEqual(["mod:admin-api", "mod:inventory", "mod:order-domain"]);
    expect(hit.find((x) => x.id === "mod:order-svc")?.distance).toBe(2);
    expect(hit.some((x) => x.id === "mod:db")).toBe(false);
    expect(hit.map((x) => x.distance)).toEqual([...hit.map((x) => x.distance)].sort((a, b) => a - b));
    // A dataset reaches whoever reads it, and what those write.
    expect(Atlas.impact(atlas, "data:graph").map((x) => x.id)).toEqual(expect.arrayContaining(["file:scripts/build.cjs", "data:html"]));
  });
});

describe("change between two collections", () => {
  const fixed = () => {
    const graph = clone(shopcore);
    // Releasing stock on timeout repairs the rule that a cancelled order holds no stock.
    graph.relations.find((r: { id: string }) => r.id === "tr:created>cancelled:pay-timeout").attrs.effect = { stock_held: false };
    return graph;
  };

  it("reports a violation that is gone as fixed and one that appeared as added", () => {
    const forward = Atlas.diff(shopcore, fixed());
    // The acceptance scenario that walks the same path starts holding too.
    expect(forward.fixed.map((c) => c.id).sort()).toEqual(["inv:order:cancel-frees-stock", "sc:order:timeout-frees-stock"]);
    expect(forward.added).toEqual([]);
    const back = Atlas.diff(fixed(), shopcore);
    expect(back.added.map((c) => c.id).sort()).toEqual(["inv:order:cancel-frees-stock", "sc:order:timeout-frees-stock"]);
    expect(back.fixed).toEqual([]);
  });

  it("reports a rule that used to pass and can no longer be checked", () => {
    const after = clone(shopcore);
    after.entities.find((e: { id: string }) => e.id === "sm:order").attrs.vars = after.entities.find((e: { id: string }) => e.id === "sm:order").attrs.vars.filter((v: { name: string }) => v.name !== "shipped");
    for (const r of after.relations) if (r.attrs?.effect) delete r.attrs.effect.shipped;
    for (const r of after.relations) if (r.attrs?.guard === "!shipped") delete r.attrs.guard;
    const d = Atlas.diff(shopcore, after);
    expect(d.weakened.map((c) => c.id)).toContain("inv:order:refund-not-shipped");
  });

  it("lists objects and relations that came and went when both graphs are at hand", () => {
    const after = clone(shopcore);
    after.entities.push({ id: "mod:new", kind: "module", name: "new", source: { file: "src/new/index.ts" }, origin: "observed" });
    const d = Atlas.diff(shopcore, after);
    expect(d.structure).toMatchObject({ entities: 1, relations: 0, entityIds: { added: ["mod:new"], removed: [] } });
  });

  it("works from the snapshot a graph carries of its previous run, and shows it on the panorama", () => {
    const now = fixed();
    now.meta.previous = Atlas.snapshot(shopcore);
    expect(Object.keys(now.meta.previous.claims)).toContain("inv:order:cancel-frees-stock");
    expect(Atlas.validate(now).errors).toEqual([]);
    const change = Atlas.home(now).change!;
    expect(change.fixed.map((c) => c.title)).toEqual(["已取消的订单不能还占着库存", "支付超时后，占用的库存被释放"]);
    expect(change.added).toEqual([]);
    expect(change.structure).toEqual({ entities: 0, relations: 0 });
    // A fragment cannot smuggle in a previous snapshot.
    expect(Atlas.mergeParts([{ name: "a.json", graph: { meta: { project: "x", previous: { claims: {} } } } }]).meta.previous).toBeUndefined();
  });
});

describe("bridges and dossiers", () => {
  const ent = (id: string, kind: string, file: string, extra: Record<string, unknown> = {}) => ({ id, kind, name: id, source: { file }, origin: "observed", ...extra });
  const tiny = () => ({
    meta: { schema: Atlas.SCHEMA, project: "tiny" },
    entities: [
      ent("mod:pay", "module", "src/pay/index.ts"),
      ent("mod:payroll", "module", "src/payroll"),
      ent("file:charge", "file", "src/pay/charge.ts"),
      ent("fn:charge", "function", "src/pay/charge.ts"),
      ent("cls:Slip", "class", "src/payroll/Slip.ts"),
      ent("cls:Pay", "class", "lib/pay.ts"),
      ent("tbl:pay", "table", "src/pay/schema.sql"),
    ],
    relations: [], traces: [], tables: [], findings: [],
  });

  it("places an object by the folder of its source file only, never by its name", () => {
    const b = Atlas.bridge(tiny());
    const to = (id: string) => b.up.get(id);
    expect(to("file:charge")).toBe("mod:pay");
    // Same file as a file entity: it lives in that file.
    expect(to("fn:charge")).toBe("file:charge");
    // src/payroll is not inside src/pay although the name starts the same.
    expect(to("cls:Slip")).toBe("mod:payroll");
    // Named like the module but read from elsewhere: left alone.
    expect(to("cls:Pay")).toBeUndefined();
    // Data is not "in" the folder of the file that declares it.
    expect(to("tbl:pay")).toBeUndefined();
    expect(b.links.every((l) => l.origin === "derived" && !!l.source.file && !!l.basis)).toBe(true);
  });

  it("does not override where the collectors already placed something", () => {
    const g = tiny();
    (g.entities[2] as Record<string, unknown>)["parent"] = "mod:payroll";
    expect(Atlas.bridge(g).up.has("file:charge")).toBe(false);
    expect(Atlas.objectScope(g, "mod:payroll").has("file:charge")).toBe(true);
  });

  it("opens a column, a state, a step or a file on the object that holds it, in focus", () => {
    expect(Atlas.pageOf(shopcore, "col:orders.status")).toEqual({ page: "tbl:orders", focus: "col:orders.status" });
    expect(Atlas.pageOf(shopcore, "st:created")).toEqual({ page: "sm:order", focus: "st:created" });
    expect(Atlas.pageOf(zustand, "file:src/middleware/persist.ts")).toEqual({ page: "mod:src/middleware", focus: "file:src/middleware/persist.ts" });
    // A participant opens what it stands for, or else the interaction it takes part in.
    expect(Atlas.pageOf(shopcore, "part:pay")).toEqual({ page: "mod:payment-svc", focus: "part:pay" });
    expect(Atlas.pageOf(shopcore, "part:user")).toEqual({ page: "trace:checkout", focus: "part:user" });
    expect(Atlas.pageOf(shopcore, "mod:db")).toEqual({ page: "mod:db", focus: null });
    expect(Atlas.dossier(shopcore, "col:orders.status")!.focus).toMatchObject({ id: "col:orders.status", kind: "column" });
  });

  it("puts users, contents, dependencies and data of an object on one diagram", () => {
    const d = Atlas.dossier(shopcore, "mod:order-svc")!;
    const p = d.panorama!;
    expect(p.bands.map((b: { label: string }) => b.label)).toEqual(["谁在用它", "它里面有什么", "它用了谁", "它读写的数据"]);
    const ids = p.nodes.map((n: { id: string }) => n.id);
    expect(ids).toEqual(expect.arrayContaining(["mod:order-api", "cls:PlaceOrder", "mod:inventory", "tbl:orders"]));
    // Things outside a module are named by their module, so neighbours are at one level.
    expect(ids).not.toContain("cls:Order");
    expect(ids).toContain("mod:order-domain");
    expect(p.edges.find((e: { to: string }) => e.to === "tbl:orders")).toMatchObject({ label: "写" });
    // The violating dependency is still on the diagram under its own id, so it can be marked.
    expect(Atlas.elementIds(p).has("dep:order-svc>payment-svc")).toBe(true);
  });

  it("says how much of each trace passes through an object, counting nested steps once", () => {
    const db = Atlas.dossier(shopcore, "mod:db")!.threads.find((t) => t.id === "trace:post-orders")!;
    const spans = shopcore.traces.find((t: { id: string }) => t.id === "trace:post-orders").steps as { at?: string; dur: number }[];
    expect(db.ms).toBe(spans.filter((s) => s.at === "mod:db").reduce((sum, s) => sum + s.dur, 0));
    expect(db.totalMs).toBe(1840);
    expect(db.share).toBeCloseTo(db.ms! / 1840);
    expect(db.measured).toBe(true);
    // The report file holds frames nested in each other: the time is the outermost one, not their sum.
    const report = Atlas.dossier(shopcore, "file:report")!.threads.find((t) => t.id === "trace:report-cpu")!;
    expect(report.ms).toBeLessThanOrEqual(report.totalMs!);
    const talk = Atlas.dossier(shopcore, "mod:payment-svc")!.threads.find((t) => t.id === "trace:checkout")!;
    expect(talk).toMatchObject({ as: ["支付服务"], count: 6 });
    expect(talk.ms).toBeUndefined();
  });

  it("leaves out the parts it has no data for instead of filling them in", () => {
    const g = tiny();
    const d = Atlas.dossier(g, "cls:Pay")!;
    expect(d).toMatchObject({ panorama: null, threads: [], runs: [], rules: [], facts: [], impact: { total: 0, rings: [] } });
    expect(Atlas.dossier(g, "nope")).toBeNull();
    expect(Atlas.dossier(shopcore, "trace:checkout")).toBeNull();
  });

  it("lists what a change reaches by distance, and what the object runs", () => {
    const d = Atlas.dossier(shopcore, "mod:pricing")!;
    expect(d.runs.map((r) => r.id).sort()).toEqual(["fn:calcDiscount", "tb:shipping"]);
    expect(d.impact.rings[0]!.distance).toBe(1);
    expect(d.impact.total).toBe(d.impact.rings.reduce((n, r) => n + r.items.length, 0));
    expect(d.impact.rings.flatMap((r) => r.items).some((x) => x.id === "mod:pricing")).toBe(false);
  });

  it("gives every object that has its own page more than a lone node, unless nothing is connected to it", () => {
    const thin = (graph: typeof shopcore) => graph.entities.filter((e: { id: string; kind: string }) => Atlas.pageOf(graph, e.id).page === e.id && ["module", "table", "class", "dataset"].includes(e.kind) && !Atlas.dossier(graph, e.id)!.panorama).map((e: { id: string }) => e.id);
    // The two that stay bare are the ones the example plants as dead: nothing uses them and they use nothing.
    expect(thin(shopcore)).toEqual(["mod:legacy-export", "tbl:audit_log_old"]);
    expect(thin(zustand)).toEqual([]);
    expect(thin(atlas)).toEqual([]);
  });

  it("rejects a trace step that says it runs in an object the graph does not have", () => {
    const g = JSON.parse(JSON.stringify(shopcore));
    g.traces[1].steps[0].at = "mod:nowhere";
    expect(Atlas.validate(g).errors.join("\n")).toContain("at 必须是已有实体");
  });
});

describe("quantified findings and the ledger", () => {
  type E = Record<string, unknown>;
  const ent = (id: string, kind: string, file: string, extra: E = {}) => ({ id, kind, name: id, source: { file }, origin: "observed", ...extra });
  const rel = (id: string, kind: string, from: string, to: string, extra: E = {}) => ({ id, kind, from, to, source: { file: "x" }, origin: "observed", ...extra });
  const base = (entities: E[], relations: E[] = [], traces: E[] = [], meta: E = {}) => ({ meta: { schema: Atlas.SCHEMA, project: "t", ...meta }, entities, relations, traces, tables: [], findings: [] as E[] });
  const by = (graph: unknown, detector: string) => Atlas.claims(graph).filter((c) => c.detector === detector);
  const code = (suspects?: { kind: string; line: number }[], metrics: E = { loc: 20, complexity: 4, depth: 2 }) => [
    ent("mod:a", "module", "src/a"),
    ent("file:a", "file", "src/a/a.ts", { parent: "mod:a", metrics: { loc: 200, complexity: 30, churn: 9 }, attrs: {} }),
    ent("fn:a", "function", "src/a/a.ts", { parent: "file:a", metrics, ...(suspects ? { attrs: { suspects } } : {}) }),
  ];
  const repeated = (measured: boolean, at?: string) => ({
    id: "tr", name: "GET /a", kind: "request", measured, source: { file: "apm.json" }, origin: "observed",
    steps: [{ id: "root", label: "GET /a", start: 0, dur: 1000 }, { id: "loop", label: "load", start: 0, dur: 600, parent: "root", ...(at ? { at } : {}) },
      ...Array.from({ length: 6 }, (_, k) => ({ id: `q${k}`, label: `select #${k}`, start: k * 100, dur: 100, parent: "loop" }))],
  });

  it("reports a function over the complexity, nesting or length threshold, weighted by how often its file changes", () => {
    const hit = by(base(code(undefined, { loc: 90, complexity: 20, depth: 6 })), "complex-function")[0]!;
    expect(hit).toMatchObject({ status: "refuted", gain: { value: 20 * 9, unit: "change", basis: "computed" }, effort: { files: 1, lines: 90 } });
    expect(by(base(code(undefined, { loc: 79, complexity: 14, depth: 4 })), "complex-function")).toEqual([]);
  });

  it("lets a graph move a threshold", () => {
    const graph = base(code(undefined, { loc: 30, complexity: 20, depth: 2 }), [], [], { thresholds: { complexity: 25 } });
    expect(by(graph, "complex-function")).toEqual([]);
  });

  it("keeps a query in a loop a suspicion without a number until a trace shows the repetition there", () => {
    const suspects = [{ kind: "loop-query", line: 12 }];
    const alone = by(base(code(suspects)), "n-plus-one")[0]!;
    expect(alone).toMatchObject({ status: "inferred", suspect: true, origin: "inferred" });
    expect(alone.gain).toBeUndefined();
    // A trace that repeats, but somewhere else, proves nothing about this function.
    const elsewhere = base(code(suspects), [], [repeated(true)]);
    expect(by(elsewhere, "n-plus-one")).toHaveLength(1);
    // The same repetition located in the function's module: one measured finding that names the line.
    const seen = base(code(suspects), [], [repeated(true, "mod:a")]);
    expect(by(seen, "n-plus-one")).toEqual([]);
    const hit = by(seen, "repeated-call")[0]!;
    expect(hit).toMatchObject({ status: "refuted", gain: { value: 500, unit: "ms", basis: "measured", trace: "tr" } });
    expect(hit.targets).toContain("fn:a");
    expect(hit.evidence).toContainEqual({ file: "src/a/a.ts", line: 12 });
  });

  it("calls time from an unmeasured trace an estimate", () => {
    expect(by(base(code(), [], [repeated(false)]), "repeated-call")[0]!.gain).toMatchObject({ basis: "estimated" });
  });

  it("flags nested loops and scans in loops as possibly quadratic, without a number", () => {
    const hit = by(base(code([{ kind: "nested-loop", line: 5 }, { kind: "loop-linear-scan", line: 7 }])), "quadratic")[0]!;
    expect(hit).toMatchObject({ status: "inferred", suspect: true });
    expect(hit.gain).toBeUndefined();
    expect(hit.title).toContain("循环套循环");
  });

  it("turns a suspicion into a finding once the agent confirms it, with an estimate it must label", () => {
    const graph = base(code([{ kind: "nested-loop", line: 5 }]));
    graph.findings.push({ id: "f:q", detector: "quadratic", confirmed: true, severity: "warn", title: "明细没有上限", why: "线上最多见过 400 条", fix: "换成 Map", targets: ["fn:a"], evidence: [{ file: "src/a/a.ts", line: 5 }], origin: "observed", gain: { value: 300, unit: "ms", basis: "estimated", text: "约省 300ms" } });
    expect(Atlas.validate(graph).errors).toEqual([]);
    expect(by(graph, "quadratic")[0]).toMatchObject({ status: "refuted", title: "明细没有上限", gain: { basis: "estimated" } });
  });

  it("rejects a gain that claims to be measured without a measured trace, or that names no basis", () => {
    const graph = base(code());
    const finding = (gain: E) => { const g = clone(graph); g.findings.push({ id: "f", severity: "warn", title: "t", why: "w", fix: "f", targets: ["fn:a"], evidence: [{ file: "a" }], origin: "inferred", gain }); return Atlas.validate(g).errors.join("\n"); };
    expect(finding({ value: 100, unit: "ms", basis: "measured" })).toContain("measured");
    expect(finding({ value: 100, unit: "ms" })).toContain("basis");
    expect(finding({ value: 100, unit: "ms", basis: "estimated" })).toBe("");
    const withTrace = clone(base(code(), [], [repeated(false)]));
    withTrace.findings.push({ id: "f", severity: "warn", title: "t", why: "w", fix: "f", targets: ["fn:a"], evidence: [{ file: "a" }], origin: "inferred", gain: { value: 1, unit: "ms", basis: "measured", trace: "tr" } });
    expect(Atlas.validate(withTrace).errors.join("\n")).toContain("measured");
  });

  it("says how much sequential steps could save at most, as an estimate", () => {
    const trace = { id: "tr", name: "GET /a", kind: "request", measured: true, source: { file: "apm.json" }, origin: "observed",
      steps: [{ id: "root", label: "GET /a", start: 0, dur: 900 }, { id: "s1", label: "a", start: 0, dur: 300, parent: "root" }, { id: "s2", label: "b", start: 300, dur: 400, parent: "root" }, { id: "s3", label: "c", start: 700, dur: 200, parent: "root" }] };
    const hit = by(base(code(), [], [trace]), "serial-calls")[0]!;
    expect(hit).toMatchObject({ status: "inferred", gain: { value: 500, basis: "estimated", upper: true } });
    // Overlapping steps already run together.
    trace.steps[2]!.start = 100;
    expect(by(base(code(), [], [trace]), "serial-calls")).toEqual([]);
  });

  it("counts duplicated and unreferenced lines", () => {
    const entities = [...code(), ent("file:b", "file", "src/a/b.ts", { parent: "mod:a", metrics: { loc: 120 }, attrs: { unreferenced: true } })];
    const graph = base(entities, [rel("dup", "duplicates", "file:a", "file:b", { attrs: { lines: 20, fromLine: 3, toLine: 9 } }), rel("dup2", "duplicates", "file:a", "file:b", { attrs: { lines: 5, fromLine: 50, toLine: 60 } })]);
    expect(by(graph, "duplicate").map((c) => c.gain)).toEqual([expect.objectContaining({ value: 20, unit: "lines", basis: "computed" })]);
    expect(by(graph, "dead-file")[0]).toMatchObject({ status: "inferred", gain: { value: 120, unit: "lines" } });
  });

  it("finds a file whose changes drag other modules along", () => {
    const mods = ["a", "b", "c", "d"].flatMap((m) => [ent(`mod:${m}`, "module", `src/${m}`), ent(`file:${m}`, "file", `src/${m}/x.ts`, { parent: `mod:${m}`, metrics: { loc: 10, churn: 5 }, attrs: {} })]);
    const co = (x: string) => rel(`co:${x}`, "cochange", "file:a", `file:${x}`, { attrs: { count: 6, imports: false } });
    expect(by(base(mods, [co("b"), co("c"), co("d")]), "shotgun")[0]).toMatchObject({ targets: expect.arrayContaining(["file:a"]), gain: { value: 3, unit: "objects" } });
    expect(by(base(mods, [co("b"), co("c")]), "shotgun")).toEqual([]);
  });

  it("finds a stable module leaning on a volatile one, a big file many lean on, and a long chain", () => {
    const m = (id: string, churn: number) => [ent(`mod:${id}`, "module", `src/${id}`), ent(`file:${id}`, "file", `src/${id}/x.ts`, { parent: `mod:${id}`, metrics: { loc: 400, churn }, attrs: {} })];
    const dep = (a: string, b: string) => rel(`d:${a}>${b}`, "depends", `mod:${a}`, `mod:${b}`);
    // core is used by u1 and u2 and changes rarely; it depends on flaky, which changes a lot and uses two things itself.
    const graph = base([...m("core", 1), ...m("u1", 3), ...m("u2", 3), ...m("flaky", 40), ...m("x", 1), ...m("y", 1)], [dep("u1", "core"), dep("u2", "core"), dep("core", "flaky"), dep("flaky", "x"), dep("flaky", "y")]);
    expect(by(graph, "unstable-dependency")[0]).toMatchObject({ targets: expect.arrayContaining(["mod:core", "mod:flaky"]), gain: { value: 2, unit: "objects" } });
    const users = Array.from({ length: 8 }, (_, k) => ent(`file:u${k}`, "file", `src/u/${k}.ts`, { metrics: { loc: 10 }, attrs: {} }));
    const big = ent("file:big", "file", "src/big.ts", { metrics: { loc: 500 }, attrs: {} });
    const god = base([big, ...users], users.map((u) => rel(`i:${u.id}`, "depends", u.id, "file:big")));
    expect(by(god, "god-file")[0]).toMatchObject({ gain: { value: 8, unit: "objects" } });
    const names = ["a", "b", "c", "d", "e", "f"];
    const chain = base(names.map((n) => ent(`mod:${n}`, "module", `src/${n}`)), names.slice(1).map((n, k) => dep(names[k]!, n)));
    expect(by(chain, "deep-chain")[0]).toMatchObject({ targets: names.map((n) => `mod:${n}`), gain: { value: 6 } });
    chain.relations.pop();
    expect(by(chain, "deep-chain")).toEqual([]);
  });

  it("ranks by unit: measured first, then gain per line touched; what has no number is listed apart", () => {
    const book = Atlas.ledger(shopcore);
    expect(book.groups.map((g) => g.unit)).toEqual(["ms", "change", "lines", "objects", "unguarded", "reuse"]);
    const time = book.groups[0]!.items;
    expect(time.map((c) => c.gain.basis)).toEqual(["measured", "measured", "estimated"]);
    expect(time[0]!.gain).toMatchObject({ value: 638, basis: "measured" });
    // An upper bound overlaps what it bounds, so the sum counts only the rest.
    expect(book.groups[0]!.total).toBe(638);
    // Complexity of a file and of its functions overlap: no sum is claimed.
    expect(book.groups[1]!.total).toBeNull();
    expect(book.groups[1]!.items[0]!.id).toBe("auto:complex-function:fn:applyRefund");
    expect(book.suspects.map((c) => c.detector).sort()).toEqual(["n-plus-one", "quadratic", "quadratic", "reinvented", "reinvented"]);
    expect(book.suspects.every((c) => c.gain === null)).toBe(true);
    expect(book.groups.flatMap((g) => g.items).every((c) => c.status !== "proved")).toBe(true);
    expect(Atlas.home(shopcore).ledger.groups[0]!.items[0]!.at).toBe("trace:post-orders");
  });

  it("shows a measured function where it lives instead of on a page of its own", () => {
    expect(Atlas.pageOf(shopcore, "fn:createOrder")).toEqual({ page: "mod:order-svc", focus: "fn:createOrder" });
    // A function with a collected flow keeps its page.
    expect(Atlas.pageOf(shopcore, "fn:calcDiscount").page).toBe("fn:calcDiscount");
    const d = Atlas.dossier(shopcore, "mod:order-svc")!;
    expect(d.functions.map((f) => f.id)).toEqual(["fn:createOrder", "fn:applyRefund"]);
    expect(Atlas.dossier(shopcore, "mod:inventory")!.facts.some((f) => f.text.includes("已在请求里测到"))).toBe(true);
  });

  it("records what could still be gained, so the next run can say whether it went down", () => {
    const before = Atlas.snapshot(shopcore);
    expect(before.totals).toMatchObject({ ms: 638 });
    const after = clone(shopcore);
    after.traces.find((t: { id: string }) => t.id === "trace:post-orders").steps = after.traces.find((t: { id: string }) => t.id === "trace:post-orders").steps.filter((s: { id: string }) => !/^span:sku-([1-9]|1[01])$/.test(s.id));
    const change = Atlas.diff(before, after);
    expect(change.totals!.find((t) => t.unit === "ms")).toMatchObject({ before: 638, after: 0 });
  });
});

describe("streams: tests, dependencies and acceptance", () => {
  const ent = (id: string, kind: string, file: string, extra: Record<string, unknown> = {}) => ({ id, kind, name: id, source: { file }, origin: "observed", ...extra });
  const rel = (id: string, kind: string, from: string, to: string, attrs?: Record<string, unknown>) => ({ id, kind, from, to, ...(attrs ? { attrs } : {}), source: { file: "x.ts" }, origin: "observed" });
  const base = (entities: unknown[], relations: unknown[] = [], extra: Record<string, unknown> = {}) => ({ meta: { schema: Atlas.SCHEMA, project: "t" }, entities, relations, ...extra });
  const by = (graph: unknown, detector: string) => Atlas.runDetectors(graph).filter((f) => f.detector === detector);
  const code = (id: string, complexity: number, churn: number) => ent(`file:${id}`, "file", `src/${id}.ts`, { parent: "mod:src", metrics: { loc: 100, complexity, churn } });
  const test = (id: string, extra: Record<string, unknown> = {}) => ent(`file:${id}.test`, "file", `tests/${id}.test.ts`, { parent: "mod:src", attrs: { test: true }, metrics: { loc: 10, complexity: 1, cases: 3, ...extra } });
  const claim = (graph: unknown, id: string) => Atlas.claims(graph).find((c) => c.id === id)!;

  it("lists complex, changing code no test refers to; and says nothing when no tests were collected", () => {
    const g = base([ent("mod:src", "module", "src"), code("a", 40, 10), code("b", 40, 10), code("c", 5, 10), test("a")], [rel("v1", "verifies", "file:a.test", "file:a")]);
    const found = by(g, "untested-hotspot");
    expect(found.map((f) => f.targets[0])).toEqual(["file:b"]);
    expect(found[0]).toMatchObject({ gain: { value: 400, unit: "unguarded", basis: "computed" } });
    g.relations = [];
    expect(by(g, "untested-hotspot")).toEqual([]);
  });

  it("reports a complex function a coverage report never saw run, and skipped tests", () => {
    const fn = ent("fn:a#f", "function", "src/a.ts", { parent: "file:a", metrics: { loc: 40, complexity: 20, coverage: 0 }, attrs: { coverageFrom: "coverage/lcov.info" } });
    const g = base([ent("mod:src", "module", "src"), code("a", 40, 3), fn, test("a", { skipped: 2 })], [rel("v1", "verifies", "file:a.test", "file:a")]);
    expect(by(g, "uncovered-function")[0]).toMatchObject({ targets: ["fn:a#f"], gain: { value: 60, unit: "unguarded" } });
    expect(by(g, "skipped-tests")[0]!.title).toContain("2 条测试被跳过");
    // A coverage figure without the report it came from is refused.
    delete (fn as { attrs?: unknown }).attrs;
    expect(Atlas.validate(g).errors.join("\n")).toContain("coverageFrom");
  });

  it("tells a rule that holds only in the model from one a test pins, and a counterexample without a regression test", () => {
    expect(by(shopcore, "unpinned-rule")[0]!.targets).toEqual(["sm:order", "inv:order:refund-not-shipped"]);
    expect(by(shopcore, "unregressed-counterexample")[0]!.targets).toEqual(["sm:order", "inv:order:cancel-frees-stock", "inv:order:always-ends"]);
    expect(by(shopcore, "untested-transition")[0]!.title).toContain("11 条流转里有 4 条没有测试走过");
    expect(claim(shopcore, "inv:order:pay-before-ship").proof).toEqual({ level: 3, name: "有测试钉住" });
    expect(claim(shopcore, "inv:order:pay-before-ship").tests![0]).toMatchObject({ file: "tests/order.test.ts", line: 96 });
    expect(claim(shopcore, "inv:order:refund-not-shipped").proof).toEqual({ level: 2, name: "模型里穷举过" });
    expect(Atlas.home(shopcore).numbers.pinned).toEqual({ total: 4, tested: 1 });
  });

  it("puts every conclusion on one rung of the evidence ladder", () => {
    const all = Atlas.claims(shopcore);
    expect(claim(shopcore, "f:wf:n-plus-1").proof.level).toBe(4);
    expect(all.find((c) => c.detector === "cycle")!.proof.name).toBe("由图谱算出");
    expect(all.filter((c) => c.status === "inferred").every((c) => c.proof.level === 1)).toBe(true);
    expect(all.filter((c) => c.status === "unchecked").every((c) => c.proof.level === 0)).toBe(true);
    expect(all.every((c) => c.status === "proved" || typeof c.accept === "string")).toBe(true);
  });

  it("refuses a verifies relation that names a rule, transition or scenario the graph does not hold", () => {
    const g = clone(shopcore);
    g.relations.find((r: { id: string }) => r.id === "ver:order.test:charge-once").attrs.rules = ["inv:nope"];
    expect(Atlas.validate(g).errors.join("\n")).toContain("inv:nope");
  });

  it("finds libraries declared but unused, used but undeclared, installed twice, barely used and spread everywhere", () => {
    expect(by(shopcore, "unused-dependency")[0]).toMatchObject({ targets: ["pkg:request"], suspect: true });
    expect(by(shopcore, "undeclared-dependency")[0]!.targets).toEqual(["pkg:uuid"]);
    expect(by(shopcore, "duplicate-version")[0]!.targets).toEqual(["pkg:axios"]);
    expect(by(shopcore, "thin-usage")[0]!.targets.sort()).toEqual(["pkg:amqplib", "pkg:left-pad", "pkg:moment"]);
    expect(by(shopcore, "scattered-dependency")[0]).toMatchObject({ targets: ["pkg:pg"], gain: { value: 9, unit: "objects" } });
    // Development tools are never imported by the code; they are not "unused".
    expect(by(shopcore, "unused-dependency")[0]!.targets).not.toContain("pkg:typescript");
    // Without any manifest there is nothing to be missing from.
    const bare = base([ent("mod:src", "module", "src"), code("a", 5, 1), ent("pkg:x", "package", "src/a.ts", { attrs: { declared: false } })], [rel("u1", "uses", "file:a", "pkg:x")]);
    expect(by(bare, "undeclared-dependency")).toEqual([]);
  });

  it("keeps a reinvented part a suspicion without a number until someone confirms it", () => {
    const all = Atlas.claims(shopcore);
    const guess = all.find((c) => c.id === "auto:reinvented:fn:utils.formatDate")!;
    expect(guess).toMatchObject({ status: "inferred", suspect: true });
    expect(guess.gain).toBeUndefined();
    expect(guess.title).toContain("已经装了 dayjs");
    const sure = all.find((c) => c.id === "f:reinvented-debounce")!;
    expect(sure).toMatchObject({ status: "refuted", gain: { value: 28, unit: "reuse", basis: "estimated" } });
    expect(Atlas.ledger(shopcore).groups.find((g) => g.unit === "reuse")!.total).toBe(28);
  });

  it("gives a library a page: who uses it and what replacing it reaches", () => {
    const d = Atlas.dossier(shopcore, "pkg:pg")!;
    expect(d.kindName).toBe("库");
    expect(d.facts.map((f) => f.text).join("；")).toContain("运行时依赖，声明版本 ^8.11.5");
    expect(d.impact.total).toBeGreaterThanOrEqual(5);
    // On other pages libraries are listed, not drawn among the project's own parts.
    const inv = Atlas.dossier(shopcore, "mod:inventory")!;
    expect(inv.packages.items.map((p) => p.id)).toEqual(["pkg:pg"]);
    expect((inv.panorama.nodes as { id: string }[]).some((n) => n.id.startsWith("pkg:"))).toBe(false);
  });

  it("says who guards an object: tests, coverage, rules no test pins", () => {
    const order = Atlas.dossier(shopcore, "mod:order-svc")!;
    expect(order.guards).toMatchObject({ count: 1, report: "coverage/lcov.info" });
    expect(order.guards!.tests[0]).toMatchObject({ id: "file:order.test", cases: 18 });
    expect(order.guards!.coverage).toBeCloseTo(0.62, 2);
    expect(Atlas.dossier(shopcore, "mod:payment-svc")!.guards).toMatchObject({ count: 0, coverage: 0 });
    const machine = Atlas.dossier(shopcore, "sm:order");
    if (machine && machine.id === "sm:order") expect(machine.guards!.transitions).toEqual({ total: 11, walked: 7 });
    // No tests collected: nothing is claimed either way.
    expect(Atlas.dossier(atlas, Atlas.directory(atlas).items.find((x) => x.kind === "dataset")!.id)!.guards).toBeNull();
  });

  it("replays acceptance scenarios on the model: passed, failed, blocked, unchecked", () => {
    const res = Object.fromEntries(Atlas.runScenarios(shopcore).map((x) => [x.id, x]));
    expect(res["sc:order:happy-path"]).toMatchObject({ status: "passed" });
    expect(res["sc:order:happy-path"]!.path.length).toBe(6);
    expect(res["sc:order:timeout-frees-stock"]!.status).toBe("failed");
    expect(res["sc:order:refund-after-ship"]).toMatchObject({ status: "blocked" });
    expect(res["sc:order:refund-after-ship"]!.reason).toContain("第 4 步");
    expect(claim(shopcore, "sc:order:happy-path")).toMatchObject({ status: "proved", proof: { level: 3 } });
    expect(claim(shopcore, "sc:order:timeout-frees-stock")).toMatchObject({ status: "refuted", stream: "accept" });
    const g = clone(shopcore);
    g.scenarios[0].given = { nope: 1 };
    expect(Atlas.runScenarios(g)[0]).toMatchObject({ status: "unchecked" });
    g.scenarios[0].expect = "state ==";
    expect(Atlas.validate(g).errors.join("\n")).toContain("sc:order:happy-path");
  });

  it("works out the tests a machine calls for and strikes the ones that exist", () => {
    const plan = Atlas.testPlan(shopcore, "sm:order");
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan).toMatchObject({ total: 11, walked: 7, exhausted: true });
    expect(plan.unreachable.map((u) => u.id)).toEqual(["tr:partial>shipped:reship"]);
    // Every reachable transition is on some path.
    const covered = new Set(plan.cases.filter((c) => c.kind === "transition").flatMap((c) => c.covers));
    expect(covered.size).toBe(10);
    // Each step of a case follows from the one before.
    for (const c of plan.cases) c.steps.forEach((s, k) => expect(s.from).toBe(k ? c.steps[k - 1]!.to : c.given.state));
    const done = plan.cases.filter((c) => c.done);
    expect(done.length).toBeGreaterThan(0);
    expect(done.every((c) => c.kind !== "regression")).toBe(true);
    expect(plan.cases.filter((c) => c.kind === "regression").map((c) => c.rule).sort()).toEqual(["inv:order:always-ends", "inv:order:cancel-frees-stock"]);
    expect(plan.todo).toBe(plan.cases.length - done.length);
    expect(Atlas.testPlan(shopcore, "mod:utils")).toMatchObject({ ok: false });
  });

  it("judges what was open last time: met, not met, or cannot be decided", () => {
    const before = Atlas.snapshot(shopcore);
    // Releasing stock on timeout makes the counterexample impossible, but no test pins the rule yet.
    const half = clone(shopcore);
    half.relations.find((r: { id: string }) => r.id === "tr:created>cancelled:pay-timeout").attrs.effect = { stock_held: false };
    const verdict = (g: unknown, id: string) => Atlas.acceptance(before, g).items.find((x) => x.id === id)!;
    expect(verdict(half, "inv:order:cancel-frees-stock")).toMatchObject({ verdict: "unmet", reason: "反例已经走不通，但还没有回归测试钉住它" });
    expect(verdict(half, "sc:order:timeout-frees-stock").verdict).toBe("met");
    const full = clone(half);
    full.relations.find((r: { id: string }) => r.id === "ver:order.test:user-cancel").attrs.rules = ["inv:order:cancel-frees-stock"];
    expect(verdict(full, "inv:order:cancel-frees-stock").verdict).toBe("met");
    expect(verdict(full, "inv:order:always-ends").verdict).toBe("unmet");
    // A finding measured on a trace cannot be called fixed when that trace was not collected again.
    const blind = clone(shopcore);
    blind.traces = blind.traces.filter((t: { id: string }) => t.id !== "trace:post-orders");
    blind.findings = blind.findings.filter((f: { gain?: { trace?: string }; targets: string[] }) => !(f.gain && f.gain.trace === "trace:post-orders") && !f.targets.some((t) => t.startsWith("span:")));
    blind.entities.forEach((e: { attrs?: { suspects?: unknown } }) => { if (e.attrs) delete e.attrs.suspects; });
    if (Atlas.validate(blind).errors.length === 0) expect(verdict(blind, "f:wf:n-plus-1").verdict).toBe("undecided");
  });

  it("holds the three gates and, when goals are declared, judges only those", () => {
    const before = Atlas.snapshot(shopcore);
    expect(Atlas.acceptance(before, shopcore)).toMatchObject({ declared: false, ok: true, met: 0 });
    // Dropping the test that pinned a rule is a downgrade even though the rule still passes.
    const loose = clone(shopcore);
    loose.relations = loose.relations.filter((r: { id: string }) => r.id !== "ver:order.test:pay-before-ship");
    const acc = Atlas.acceptance(before, loose);
    expect(acc.gates.downgraded.map((c) => c.id)).toEqual(["inv:order:pay-before-ship"]);
    expect(acc.gates.downgraded[0]).toMatchObject({ from: "有测试钉住", to: "由图谱算出" });
    expect(acc.ok).toBe(false);
    const goal = clone(shopcore);
    goal.goals = [{ id: "goal:1", claim: "inv:order:cancel-frees-stock" }];
    expect(Atlas.validate(goal).errors).toEqual([]);
    expect(Atlas.acceptance(before, goal)).toMatchObject({ declared: true, unmet: 1, ok: false });
    expect(Atlas.acceptance(before, goal).items).toHaveLength(1);
  });

  it("shows where each stream stops: collected, in the graph, concluded", () => {
    const rows = Object.fromEntries(Atlas.streams(shopcore).map((s) => [s.id, s.cells.map((c) => c.state)]));
    expect(Object.keys(rows)).toEqual(["structure", "behaviour", "perf", "complexity", "tests", "deps", "accept"]);
    expect(rows["tests"]).toEqual(["ok", "ok", "warn"]);
    // Atlas collected on itself has no machine and no traces, and says so instead of leaving the row out.
    const self = Object.fromEntries(Atlas.streams(atlas).map((s) => [s.id, s.cells.map((c) => c.state)]));
    expect(self["behaviour"]).toEqual(["empty", "empty", "empty"]);
    expect(self["perf"]![1]).toBe("empty");
    const old = clone(shopcore);
    old.relations = old.relations.filter((r: { kind: string }) => r.kind !== "verifies" && r.kind !== "uses");
    old.entities = old.entities.filter((e: { kind: string }) => e.kind !== "package");
    old.scenarios = [];
    old.findings = old.findings.filter((f: { detector?: string }) => f.detector !== "reinvented");
    expect(Atlas.validate(old).errors).toEqual([]);
    const cells = Object.fromEntries(Atlas.streams(old).map((s) => [s.id, s.cells.map((c) => c.state)]));
    expect(cells["deps"]!.slice(0, 2)).toEqual(["empty", "empty"]);
    expect(cells["tests"]![1]).toBe("empty");
  });

  it("still reads graphs written before tests and libraries were collected", () => {
    const old = clone(shopcore);
    old.meta.schema = "atlas.graph/3";
    expect(Atlas.validate(old).errors).toEqual([]);
    const merged = Atlas.mergeParts([{ name: "a.json", graph: { meta: { project: "x" }, scenarios: shopcore.scenarios.slice(0, 1), goals: [{ id: "g", claim: "c" }] } }]);
    expect(merged.scenarios).toHaveLength(1);
    expect(merged.goals).toHaveLength(1);
  });
});

