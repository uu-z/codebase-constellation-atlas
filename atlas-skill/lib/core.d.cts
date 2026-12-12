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
export const CATALOG: { cells: { id: string; chart: string }[] };
export const RECIPES: Record<string, unknown>;
export function validate(graph: unknown): { errors: string[]; warnings: string[] };
export function runDetectors(graph: unknown): Finding[];
export function mergeFindings(graph: unknown): Finding[];
export function available(graph: unknown, cellId: string): { state: "ready" | "missing" | "none"; missing?: string };
export function scopes(graph: unknown, cellId: string): { id: string; name: string }[];
export function project(graph: unknown, cellId: string, scope?: string): Diagram;
export function projectCustom(graph: unknown, sel: { kind: string; rel: string; form: string }): Diagram;
export function elementIds(diagram: Diagram): Set<string>;
export function recommend(graph: unknown, kind: string, relKind: string): { form: string; reason: string };
