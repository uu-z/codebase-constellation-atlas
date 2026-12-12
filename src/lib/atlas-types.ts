export type Severity = "critical" | "warn" | "info";
export type Form = "网" | "层" | "轴" | "格" | "流" | "树";
export type DomainId = "A" | "B" | "C" | "D" | "E" | "F" | "G";

export interface Issue {
  id: string;
  severity: Severity;
  title: string;
  why: string;
  location: string;
  fix: string;
  /** Element ids inside the diagram this issue is drawn on. */
  targets: string[];
}

export interface GraphNode {
  id: string;
  label: string;
  sub?: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  shape?: "box" | "pill" | "diamond" | "table";
  fields?: string[];
  ghost?: boolean;
}
export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
  curve?: number;
}
export interface GraphDiagram {
  kind: "graph";
  width: number;
  height: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  bands?: { label: string; y: number; h: number }[];
  rings?: { cx: number; cy: number; r: number; label: string }[];
}

export interface GridCell {
  text: string;
  tone?: "on" | "mute";
}
export interface GridDiagram {
  kind: "grid";
  rowTitle: string;
  colTitle: string;
  rows: string[];
  cols: string[];
  /** Keyed "row:col" by index. A missing key is an empty cell. */
  cells: Record<string, GridCell>;
  emptyText?: string;
  cellW?: number;
  diagonal?: boolean;
}

export interface SequenceDiagram {
  kind: "sequence";
  actors: { id: string; label: string }[];
  messages: { id: string; from: string; to: string; label: string; dashed?: boolean }[];
}

export interface WaterfallDiagram {
  kind: "waterfall";
  total: number;
  spans: { id: string; label: string; depth: number; start: number; dur: number }[];
}

export interface FlameDiagram {
  kind: "flame";
  /** start and width are percentages of total time. */
  frames: { id: string; label: string; depth: number; start: number; width: number }[];
}

export interface ScatterDiagram {
  kind: "scatter";
  xLabel: string;
  yLabel: string;
  dangerLabel: string;
  /** x and y run 0-100. */
  points: { id: string; label: string; x: number; y: number; r: number }[];
}

export type Diagram =
  | GraphDiagram
  | GridDiagram
  | SequenceDiagram
  | WaterfallDiagram
  | FlameDiagram
  | ScatterDiagram;

export interface DiagramSample {
  diagram: Diagram;
  issues: Issue[];
}

export const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, warn: 1, info: 2 };
export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "严重",
  warn: "警告",
  info: "提示",
};
