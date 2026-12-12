import type { GraphDiagram, GraphEdge, GraphNode } from "@/lib/atlas-types";
import { nodeDims } from "./layout";
import { elProps, elState, FILL, FILL_SOFT, MONO, STROKE, type MarkCtx } from "./marks";

interface Pt {
  x: number;
  y: number;
}

/** Point where the line from the node's centre towards `to` leaves its outline. */
function borderPoint(n: GraphNode, to: Pt, pad = 5): Pt {
  const { w, h } = nodeDims(n);
  const dx = to.x - n.x;
  const dy = to.y - n.y;
  if (dx === 0 && dy === 0) return { x: n.x, y: n.y };
  const hw = w / 2 + pad;
  const hh = h / 2 + pad;
  const t =
    n.shape === "diamond"
      ? 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
      : Math.min(
          dx === 0 ? Infinity : hw / Math.abs(dx),
          dy === 0 ? Infinity : hh / Math.abs(dy),
        );
  return { x: n.x + dx * t, y: n.y + dy * t };
}

function edgeGeometry(a: GraphNode, b: GraphNode, curve: number | undefined) {
  if (!curve) {
    const p0 = borderPoint(a, b);
    const p1 = borderPoint(b, a);
    return {
      d: `M${p0.x} ${p0.y}L${p1.x} ${p1.y}`,
      label: { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 },
    };
  }
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const c = {
    x: (a.x + b.x) / 2 + (-(b.y - a.y) / len) * curve,
    y: (a.y + b.y) / 2 + ((b.x - a.x) / len) * curve,
  };
  const p0 = borderPoint(a, c);
  const p1 = borderPoint(b, c);
  return {
    d: `M${p0.x} ${p0.y}Q${c.x} ${c.y} ${p1.x} ${p1.y}`,
    label: { x: 0.25 * p0.x + 0.5 * c.x + 0.25 * p1.x, y: 0.25 * p0.y + 0.5 * c.y + 0.25 * p1.y },
  };
}

function Edge({ edge, a, b, ctx }: { edge: GraphEdge; a: GraphNode; b: GraphNode; ctx: MarkCtx }) {
  const st = elState(ctx, [edge.id]);
  const geo = edgeGeometry(a, b, edge.curve);
  const name = edge.label ?? `${a.label} → ${b.label}`;
  return (
    <g {...elProps(ctx, st, edge.id, name)}>
      <path d={geo.d} fill="none" stroke="transparent" strokeWidth={14} />
      <path
        d={geo.d}
        fill="none"
        className={st.sev ? STROKE[st.sev] : "stroke-primary/45"}
        strokeWidth={st.isActive ? 2.5 : st.sev ? 1.75 : 1.25}
        strokeDasharray={edge.dashed ? "5 4" : undefined}
        markerEnd={`url(#arrow-${st.sev ?? "none"})`}
      />
      {edge.label ? (
        <text
          x={geo.label.x}
          y={geo.label.y}
          textAnchor="middle"
          dominantBaseline="middle"
          className={`${MONO} stroke-background ${st.sev ? FILL[st.sev] : "fill-muted-foreground"}`}
          strokeWidth={5}
          paintOrder="stroke"
        >
          {edge.label}
        </text>
      ) : null}
    </g>
  );
}

function Node({ node, ctx }: { node: GraphNode; ctx: MarkCtx }) {
  const st = elState(ctx, [node.id]);
  const { w, h } = nodeDims(node);
  const x = node.x - w / 2;
  const y = node.y - h / 2;
  const shapeClass = st.sev
    ? `${FILL_SOFT[st.sev]} ${STROKE[st.sev]}`
    : node.ghost
      ? "fill-transparent stroke-muted-foreground/60"
      : "fill-card stroke-primary/45";
  const strokeWidth = st.isActive ? 2.5 : st.sev ? 1.5 : 1;
  const dash = node.ghost ? "5 4" : undefined;
  const labelClass = `${MONO} ${node.ghost && !st.sev ? "fill-muted-foreground" : "fill-foreground"}`;

  let body;
  if (node.shape === "diamond") {
    body = (
      <polygon
        points={`${node.x},${y} ${x + w},${node.y} ${node.x},${y + h} ${x},${node.y}`}
        className={shapeClass}
        strokeWidth={strokeWidth}
      />
    );
  } else if (node.shape === "table") {
    body = (
      <>
        <rect x={x} y={y} width={w} height={h} rx={5} className={shapeClass} strokeWidth={strokeWidth} />
        <line x1={x} x2={x + w} y1={y + 28} y2={y + 28} className={st.sev ? STROKE[st.sev] : "stroke-primary/45"} />
        {(node.fields ?? []).map((f, i) => (
          <text key={f} x={x + 12} y={y + 46 + i * 22} className={`${MONO} fill-muted-foreground`}>
            {f}
          </text>
        ))}
      </>
    );
  } else {
    body = (
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={node.shape === "pill" ? h / 2 : 6}
        className={shapeClass}
        strokeWidth={strokeWidth}
        strokeDasharray={dash}
      />
    );
  }

  const labelY = node.shape === "table" ? y + 15 : node.sub ? node.y - 8 : node.y;
  return (
    <g {...elProps(ctx, st, node.id, node.label)}>
      {body}
      <text
        x={node.x}
        y={labelY}
        textAnchor="middle"
        dominantBaseline="central"
        className={`${labelClass} ${node.shape === "table" ? "font-bold" : ""}`}
      >
        {node.label}
      </text>
      {node.sub ? (
        <text
          x={node.x}
          y={node.y + 11}
          textAnchor="middle"
          dominantBaseline="central"
          className={`font-mono text-[10.5px] ${st.sev ? FILL[st.sev] : "fill-muted-foreground"}`}
        >
          {node.sub}
        </text>
      ) : null}
      {st.sev ? (
        <g>
          <circle cx={x + w - 2} cy={y + 2} r={9} className={`${FILL[st.sev]} stroke-background`} strokeWidth={2} />
          <text
            x={x + w - 2}
            y={y + 2}
            textAnchor="middle"
            dominantBaseline="central"
            className="fill-background font-mono text-[12px] font-bold"
          >
            !
          </text>
        </g>
      ) : null}
    </g>
  );
}

const ARROWS = [
  ["none", "fill-primary/70"],
  ["critical", "fill-critical"],
  ["warn", "fill-warn"],
  ["info", "fill-info"],
] as const;

export function GraphView({ d, ctx }: { d: GraphDiagram; ctx: MarkCtx }) {
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  return (
    <svg width={d.width} height={d.height} viewBox={`0 0 ${d.width} ${d.height}`}>
      <defs>
        {ARROWS.map(([name, cls]) => (
          <marker
            key={name}
            id={`arrow-${name}`}
            viewBox="0 0 10 10"
            refX={9}
            refY={5}
            markerWidth={7}
            markerHeight={7}
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5L0 10z" className={cls} />
          </marker>
        ))}
      </defs>
      {d.bands?.map((b) => (
        <g key={b.label}>
          <rect
            x={10}
            y={b.y}
            width={d.width - 20}
            height={b.h}
            rx={8}
            className="fill-card/40 stroke-border"
            strokeDasharray="3 5"
          />
          <text x={26} y={b.y + 22} className={`${MONO} fill-muted-foreground`}>
            {b.label}
          </text>
        </g>
      ))}
      {d.rings?.map((r) => (
        <g key={r.label}>
          <circle
            cx={r.cx}
            cy={r.cy}
            r={r.r}
            className="fill-primary/[0.035] stroke-border"
            strokeDasharray="3 5"
          />
          <text
            x={r.cx}
            y={r.cy - r.r + 20}
            textAnchor="middle"
            className={`${MONO} fill-muted-foreground`}
          >
            {r.label}
          </text>
        </g>
      ))}
      {d.edges.map((e) => {
        const a = byId.get(e.from);
        const b = byId.get(e.to);
        return a && b ? <Edge key={e.id} edge={e} a={a} b={b} ctx={ctx} /> : null;
      })}
      {d.nodes.map((n) => (
        <Node key={n.id} node={n} ctx={ctx} />
      ))}
    </svg>
  );
}
