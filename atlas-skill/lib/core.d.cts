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
}
export function parseExpr(text: string): unknown;
export function checkInvariants(graph: unknown, opt?: { limit?: number }): RuleResult[];
export function claims(graph: unknown, opt?: { limit?: number }): Claim[];
export function toTLA(graph: unknown, machineId: string): string;
