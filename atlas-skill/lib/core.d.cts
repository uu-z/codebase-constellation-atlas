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
}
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
