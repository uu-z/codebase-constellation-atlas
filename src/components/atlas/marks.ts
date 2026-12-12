import type { KeyboardEvent, MouseEvent } from "react";
import { SEVERITY_LABEL, SEVERITY_ORDER, type Severity } from "@/lib/atlas-types";

export interface MarkCtx {
  /** Worst severity per element id. */
  marks: Record<string, Severity>;
  /** Elements of the selected finding, or null when nothing is selected. */
  active: ReadonlySet<string> | null;
  onPick: (elementId: string) => void;
}

export const STROKE: Record<Severity, string> = {
  critical: "stroke-critical",
  warn: "stroke-warn",
  info: "stroke-info",
};
export const FILL: Record<Severity, string> = {
  critical: "fill-critical",
  warn: "fill-warn",
  info: "fill-info",
};
export const FILL_SOFT: Record<Severity, string> = {
  critical: "fill-critical/15",
  warn: "fill-warn/15",
  info: "fill-info/15",
};
export const TEXT: Record<Severity, string> = {
  critical: "text-critical",
  warn: "text-warn",
  info: "text-info",
};
export const BG: Record<Severity, string> = {
  critical: "bg-critical",
  warn: "bg-warn",
  info: "bg-info",
};
export const GLOW: Record<Severity, string> = {
  critical: "drop-shadow(0 0 7px var(--critical))",
  warn: "drop-shadow(0 0 7px var(--warn))",
  info: "drop-shadow(0 0 7px var(--info))",
};

export interface ElState {
  sev: Severity | undefined;
  pickId: string | undefined;
  isActive: boolean;
  dim: boolean;
}

/** State of one drawn element; ids lists its own id plus any group ids (row, column) it sits in. */
export function elState(ctx: MarkCtx, ids: string[]): ElState {
  let sev: Severity | undefined;
  let pickId: string | undefined;
  for (const id of ids) {
    const s = ctx.marks[id];
    if (s && (!sev || SEVERITY_ORDER[s] < SEVERITY_ORDER[sev])) {
      sev = s;
      pickId = id;
    }
  }
  const active = ctx.active;
  const isActive = active !== null && ids.some((id) => active.has(id));
  return { sev, pickId, isActive, dim: active !== null && !isActive };
}

/** Props for the <g> that wraps an element: flagged ones become buttons. */
export function elProps(ctx: MarkCtx, st: ElState, id: string, label: string) {
  const base = {
    "data-el": id,
    opacity: st.dim ? 0.28 : 1,
    style: {
      transition: "opacity 200ms",
      ...(st.isActive && st.sev ? { filter: GLOW[st.sev] } : {}),
    },
  };
  const pickId = st.pickId;
  if (!st.sev || !pickId) return base;
  return {
    ...base,
    role: "button",
    tabIndex: 0,
    "aria-label": `${SEVERITY_LABEL[st.sev]}：${label}`,
    className: "cursor-pointer outline-hidden",
    onClick: (e: MouseEvent) => {
      e.stopPropagation();
      ctx.onPick(pickId);
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        ctx.onPick(pickId);
      }
    },
  };
}

export const MONO = "font-mono text-[12px]";
