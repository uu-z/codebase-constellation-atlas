import type { Diagram, GraphNode, GridDiagram } from "@/lib/atlas-types";

export const GRID = { pad: 20, headW: 150, headH: 64, cellH: 44 };
export const gridCellW = (d: GridDiagram) => d.cellW ?? 96;

export const SEQ = { x0: 100, gap: 190, top: 120, step: 54 };
export const WF = { pad: 20, labelW: 330, timeW: 820, top: 56, rowH: 28 };
export const FLAME = { pad: 20, top: 44, width: 1100, rowH: 36 };
export const SCATTER = { left: 70, top: 30, w: 820, h: 520 };

export function nodeDims(n: GraphNode): { w: number; h: number } {
  if (n.shape === "table") return { w: n.w ?? 190, h: 30 + (n.fields?.length ?? 0) * 22 };
  if (n.shape === "diamond") return { w: n.w ?? 170, h: n.h ?? 72 };
  return { w: n.w ?? 132, h: n.h ?? 44 };
}

export function diagramSize(d: Diagram): { width: number; height: number } {
  switch (d.kind) {
    case "graph":
      return { width: d.width, height: d.height };
    case "grid":
      return {
        width: GRID.pad * 2 + GRID.headW + d.cols.length * gridCellW(d),
        height: GRID.pad * 2 + GRID.headH + d.rows.length * GRID.cellH,
      };
    case "sequence":
      return {
        width: SEQ.x0 * 2 + (d.actors.length - 1) * SEQ.gap,
        height: SEQ.top + d.messages.length * SEQ.step + 20,
      };
    case "waterfall":
      return {
        width: WF.pad * 2 + WF.labelW + WF.timeW + 70,
        height: WF.top + d.spans.length * WF.rowH + WF.pad,
      };
    case "flame": {
      const depth = Math.max(...d.frames.map((f) => f.depth)) + 1;
      return { width: FLAME.pad * 2 + FLAME.width, height: FLAME.top + depth * FLAME.rowH + FLAME.pad };
    }
    case "scatter":
      return { width: SCATTER.left + SCATTER.w + 40, height: SCATTER.top + SCATTER.h + 60 };
  }
}
