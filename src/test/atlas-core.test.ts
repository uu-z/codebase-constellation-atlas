import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import Atlas from "../../atlas-skill/lib/core.cjs";

const load = (name: string) =>
  JSON.parse(readFileSync(path.resolve(__dirname, "../../atlas-skill/examples", name), "utf8"));
const shopcore = load("shopcore.graph.json");
const zustand = load("zustand.graph.json");
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("graph validation", () => {
  it("accepts both example graphs", () => {
    expect(Atlas.validate(shopcore).errors).toEqual([]);
    expect(Atlas.validate(zustand).errors).toEqual([]);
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
    expect(hits("repeated-call")[0]?.targets).toHaveLength(13);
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
    for (const graph of [shopcore, zustand]) {
      const ids = Atlas.directory(graph).items.map((x) => x.id).sort();
      const expected = [...graph.entities, ...(graph.traces || []), ...(graph.tables || []), ...(graph.invariants || [])].map((x: { id: string }) => x.id).sort();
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
    expect(zustand.meta.schema).toBe("atlas.graph/1");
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
