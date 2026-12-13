export interface Finding {
  id: string;
  severity: "critical" | "warn" | "info";
  detector?: string;
  title: string;
  targets: string[];
  auto?: boolean;
  annotated?: boolean;
  unconfirmed?: boolean;
}
export interface Diagram {
  kind: string;
  [key: string]: unknown;
}
export const SCHEMA: string;
export const SCHEMAS: string[];
export const RECIPES: Record<string, { name: string }>;
export function validate(graph: unknown): { errors: string[]; warnings: string[] };
export function runDetectors(graph: unknown): Finding[];
export function mergeFindings(graph: unknown): Finding[];
export function available(graph: unknown, cellId: string): { state: "ready" | "missing" | "none"; missing?: string };
export function scopes(graph: unknown, cellId: string): { id: string; name: string }[];
export function project(graph: unknown, cellId: string, scope?: string): Diagram;
export function elementIds(diagram: Diagram): Set<string>;
export interface DirectoryItem {
  id: string;
  name: string;
  kind: string;
  category: string;
  parent?: string;
}
export function directory(graph: unknown): { items: DirectoryItem[]; groups: { kind: string; name: string; items: DirectoryItem[] }[] };
export function objectScope(graph: unknown, id?: string): Set<string>;
export function objectViews(graph: unknown, id?: string): { id: string; name: string }[];
export function projectObject(graph: unknown, id?: string, view?: string): { diagram: Diagram; item: DirectoryItem | null; view: string; views: { id: string; name: string }[]; targets: string[] };
export interface ReplayStep {
  state: string;
  name: string;
  vars: Record<string, unknown>;
  via: string | null;
  label: string | null;
}
export interface RuleResult {
  id: string;
  machine: string | null;
  status: "proved" | "refuted" | "unchecked";
  reason: string | null;
  counterexample: ReplayStep[] | null;
  explored: number;
  exhausted: boolean;
}
export interface Claim {
  id: string;
  rule?: boolean;
  status: "proved" | "refuted" | "inferred" | "unchecked";
  severity: "critical" | "warn" | "info" | null;
  title: string;
  why: string;
  targets: string[];
  scope?: string;
  counterexample?: ReplayStep[] | null;
  paradigm?: string;
  partOf?: string;
  parts?: string[];
  hits?: AlignmentHit[];
  evidence?: { file: string; line?: number; note?: string }[];
  fix?: string;
  detector?: string;
  /** Read off how the code is written and not confirmed by a trace or a person. */
  suspect?: boolean;
  gain?: Gain;
  effort?: Effort;
  /** The stream the conclusion belongs to: structure, behaviour, perf, complexity, tests, deps or accept. */
  stream: string;
  /** How far it has been carried: 0 unchecked, 1 inferred, 2 computed from the graph or the model, 3 pinned by a test, 4 seen in a measured run. */
  proof: { level: 0 | 1 | 2 | 3 | 4; name: string };
  /** What has to be true for it to count as dealt with; absent on what already passes. */
  accept?: string;
  /** The tests that say they check this rule or scenario. */
  tests?: { file: string; line?: number; name: string }[];
  scenario?: boolean;
  outcome?: "passed" | "failed" | "blocked" | "unchecked";
  walk?: ReplayStep[] | null;
}
/** What fixing a problem gains, in a real unit, and where the number comes from. */
export interface Gain { value: number; unit: "ms" | "change" | "lines" | "objects" | "unguarded" | "reuse"; basis: "measured" | "computed" | "estimated"; text: string; trace?: string; upper?: boolean }
export interface Effort { files?: number; lines?: number }
export interface LedgerRow { id: string; title: string; severity: string | null; status: string; detector: string | null; gain: Gain | null; effort: Effort | null; at: string | null }
export interface Ledger { groups: { unit: Gain["unit"]; name: string; total: number | null; items: (LedgerRow & { gain: Gain })[] }[]; suspects: LedgerRow[]; totals: Record<string, number> }
/** Open conclusions with a number, grouped by unit, best return first; units are never mixed into one score. */
export function ledger(graph: unknown, claims?: Claim[], scope?: Set<string> | null): Ledger;
export const THRESHOLDS: Record<string, number>;
export const UNITS: Record<string, string>;
export const BASES: Record<string, string>;
export function parseExpr(text: string): unknown;
export function checkInvariants(graph: unknown, opt?: { limit?: number }): RuleResult[];
export function claims(graph: unknown, opt?: { limit?: number }): Claim[];
export function toTLA(graph: unknown, machineId: string): string;
export interface AlignmentHit {
  text: string;
  targets: string[];
  source?: { file: string; line?: number } | null;
}
export interface AlignmentRule {
  id: string;
  rule: string;
  name: string;
  status: "proved" | "refuted" | "unchecked";
  reason: string | null;
  hits: AlignmentHit[];
  checked: number;
}
export interface Alignment {
  id: string;
  paradigm: string;
  name: string;
  roles: { id: string; name: string; members: string[] }[];
  rules: AlignmentRule[];
}
export const PARADIGMS: Record<string, { name: string; summary: string; rules: { id: string; name: string }[] }>;
export function alignment(graph: unknown, opt?: { limit?: number }): Alignment[];
export function openParadigms(graph: unknown): { id: string; name: string }[];
export function mergeParts(parts: { name: string; digest?: string; graph: unknown }[]): any;
export interface SimAction {
  id: string;
  label: string;
  to: string;
  toName: string;
  enabled: boolean;
  guard: string | null;
}
export interface Simulator {
  ok: true;
  vars: { name: string; values: unknown[]; init: unknown }[];
  inferred: number;
  current(): ReplayStep;
  history(): ReplayStep[];
  ahead(): number;
  actions(): SimAction[];
  step(id: string): { ok: true } | { ok: false; reason: string };
  back(): boolean;
  forward(): boolean;
  reset(): void;
  load(path: ReplayStep[]): void;
  violations(): { id: string; name: string }[];
  status(): { final: boolean; stuck: boolean };
}
export function simulator(graph: unknown, machineId: string): Simulator | { ok: false; reason: string };
export function machineSlice(graph: unknown, machineId: string): any;
export interface TreeNode {
  id: string;
  name: string;
  kind: string;
  children: TreeNode[];
}
export function tree(graph: unknown): { roots: TreeNode[]; loose: { kind: string; name: string; items: TreeNode[] }[] };
export interface Lens {
  id: "overview" | "structure" | "behaviour";
  name: string;
  default: boolean;
  views: { id: string; name: string }[];
}
export function lenses(graph: unknown, id?: string | null): Lens[];
export interface Change {
  since: { generatedAt: string | null; commit: string | null };
  added: { id: string; title: string }[];
  fixed: { id: string; title: string }[];
  weakened: { id: string; title: string }[];
  /** Same conclusion with less behind it than last time: a test or a measurement is gone. */
  downgraded: { id: string; title: string; from: string; to: string }[];
  totals?: { unit: string; name: string; before: number; after: number }[];
  structure: { entities: number; relations: number; entityIds?: { added: string[]; removed: string[] }; relationIds?: { added: string[]; removed: string[] } };
}
export interface Home {
  width: number;
  height: number;
  unit: string;
  sized: boolean;
  hidden: number;
  frames: { label: string; x: number; y: number; w: number; h: number }[];
  tiles: { id: string; label: string; kind: string; debt: number; size: number; issues: number; severity: "critical" | "warn" | "info" | null; x: number; y: number; w: number; h: number }[];
  numbers: { rules: Record<"proved" | "refuted" | "unchecked", number>; paradigms: Record<"proved" | "refuted" | "unchecked", number>; issues: Record<"critical" | "warn" | "info", number>; pinned: { total: number; tested: number } | null };
  start: { id: string; title: string; severity: string | null; status: string; at: string | null }[];
  ledger: Ledger;
  runnable: { id: string; name: string }[];
  others: { kind: string; name: string; n: number }[];
  change: Change | null;
}
export function home(graph: unknown, id?: string | null, claims?: Claim[]): Home;
export function lineage(graph: unknown, claims?: Claim[]): { id: "bronze" | "silver" | "gold"; name: string; state: "ok" | "warn" | "bad" | "unknown"; lines: string[] }[];
export function locate(graph: unknown, claim: Claim): string | null;
export function resolve(graph: unknown, key: string): string | null;
export interface Description {
  id: string;
  name: string;
  kind: string;
  kindName: string;
  layer: string | null;
  roles: { paradigm: string; role: string }[];
  contains: number;
  uses: { id: string; name: string; kind: string; via: string; source: { file: string; line?: number } }[];
  usedBy: { id: string; name: string; kind: string; via: string; source: { file: string; line?: number } }[];
  claims: { id: string; status: string; severity: string | null; title: string; why: string }[];
  /** Set when the object has no page of its own: the holder the facts and threads below are about. */
  page: { id: string; name: string; kind: string } | null;
  facts: string[];
  threads: { id: string; name: string; kind: string; measured: boolean; steps: number; ms?: number; totalMs?: number; share?: number; rank?: number; among?: number; as?: string[] }[];
  runs: (Brief & { can: string })[];
  located: BridgeLink | null;
  model: null | {
    states: { name: string; initial: boolean; final: boolean }[];
    vars: { name: string; label: string; values: unknown[]; init: unknown }[];
    actions: { from: string; label: string; to: string; guard: string | null; effect: Record<string, unknown> | null }[];
  };
}
export function describe(graph: unknown, id: string, claims?: Claim[]): Description | null;
export function impact(graph: unknown, id: string): { id: string; name: string; kind: string; distance: number }[];
export interface Brief { id: string; name: string; kind: string; kindName: string }
export interface Thread {
  id: string; name: string; kind: string; kindName: string; measured: boolean; steps: string[]; count: number; of: number; touches: string[];
  /** Timed traces only. */
  ms?: number; totalMs?: number; share?: number; rank?: number; among?: number; slowest?: { id: string; label: string; ms: number };
  /** Interactions only: the participants it is in the conversation. */
  as?: string[];
}
export interface Dossier extends Brief {
  source: { file: string; line?: number };
  origin: string;
  layer: string | null;
  /** Set when the object's place was derived from its file path instead of collected. */
  located: BridgeLink | null;
  focus: (Brief & { source: { file: string; line?: number }; usedBy: number; uses: number; onMap: boolean; claims: number }) | null;
  facts: { text: string; tone: "" | "bad" | "warn"; targets: string[]; open?: string }[];
  panorama: any | null;
  threads: Thread[];
  runs: (Brief & { can: string; lens: string })[];
  impact: { total: number; rings: { distance: number; items: Brief[] }[] };
  rules: { id: string; title: string; status: string; severity: string | null; of: string }[];
  functions: (Brief & { complexity: number; depth: number; loc: number; churn: number })[];
  ledger: Ledger;
  /** Who stands guard over it; null when no tests were collected or it holds nothing to guard. */
  guards: null | { count: number; tests: (Brief & { links: number; cases: number | null })[]; coverage: number | null; report: string | null; unpinned: { id: string; title: string; status: string }[]; transitions: { total: number; walked: number } | null };
  packages: { total: number; items: (Brief & { files: number; count: number })[] };
  heat: { loc: number; churn: number; hot: (Brief & { churn: number })[]; together: (Brief & { count: number; declared: boolean })[] };
}
export interface BridgeLink { id: string; kind: "located-in"; from: string; to: string; origin: "derived"; source: { file: string }; basis: string }
/** Where objects live when no collector said so, derived from source file paths only. Never stored in the graph. */
export function bridge(graph: unknown): { links: BridgeLink[]; up: Map<string, string> };
/** The page an object is shown on; a column, step, state, event, file or participant opens its holder with itself in focus. */
export function pageOf(graph: unknown, id: string): { page: string; focus: string | null };
export function pathOf(graph: unknown, id: string): { id: string; name: string; kind: string }[];
/** Everything the graph knows about one object: facts, one diagram across all relations, what passes through it, what a change reaches. */
export function dossier(graph: unknown, id: string, claims?: Claim[]): Dossier | null;
export const LEAF_KINDS: string[];
export function snapshot(graph: unknown, claims?: Claim[]): any;
export function diff(before: unknown, after: unknown, claims?: Claim[]): Change;
export interface ScenarioResult { id: string; status: "passed" | "failed" | "blocked" | "unchecked"; reason: string | null; path: ReplayStep[] }
/** Replays each acceptance scenario on the model. */
export function runScenarios(graph: unknown): ScenarioResult[];
export interface TestCase {
  id: string; kind: "transition" | "guard" | "regression"; title: string;
  given: { state: string; vars: Record<string, unknown> };
  steps: { event: string; from: string; to: string; vars: Record<string, unknown>; via: string | null }[];
  expect: { state: string; vars: Record<string, unknown> };
  reject?: { event: string; guard: string };
  rule?: string;
  covers: string[];
  /** Collected tests already say they cover it. */
  done: boolean;
}
export type TestPlan = { ok: false; reason: string } | { ok: true; machine: { id: string; name: string }; exhausted: boolean; total: number; walked: number; unreachable: { id: string; event: string; from: string }[]; cases: TestCase[]; todo: number };
/** The tests a machine calls for, worked out from the model the checker explores. */
export function testPlan(graph: unknown, machineId: string): TestPlan;
export interface Acceptance {
  /** True when the fragment declared goals; then only those are judged. */
  declared: boolean;
  items: { id: string; title: string; verdict: "met" | "unmet" | "undecided"; reason: string }[];
  met: number; unmet: number; undecided: number;
  gates: { added: Change["added"]; weakened: Change["weakened"]; downgraded: Change["downgraded"] };
  ok: boolean;
}
/** After a change: each conclusion that was open before (or each declared goal) judged met, unmet or undecided, plus the three gates. */
export function acceptance(before: unknown, graph: unknown, claims?: Claim[]): Acceptance;
export interface Stream { id: string; name: string; cells: { tier: "bronze" | "silver" | "gold"; state: "ok" | "warn" | "empty"; text: string }[] }
/** One row per stream, one cell per medallion tier; an empty cell is where that stream stops in this project. */
export function streams(graph: unknown, claims?: Claim[]): Stream[];
export const STREAMS: { id: string; name: string }[];
export const PROOF: string[];
