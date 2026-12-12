import type { ScatterDiagram } from "@/lib/atlas-types";
import { diagramSize, SCATTER as S } from "./layout";
import { elProps, elState, FILL, FILL_SOFT, MONO, STROKE, type MarkCtx } from "./marks";

export function ScatterView({ d, ctx }: { d: ScatterDiagram; ctx: MarkCtx }) {
  const { width, height } = diagramSize(d);
  const px = (x: number) => S.left + (x / 100) * S.w;
  const py = (y: number) => S.top + (1 - y / 100) * S.h;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <rect x={S.left} y={S.top} width={S.w} height={S.h} className="fill-card/40 stroke-border" />
      {[25, 50, 75].map((v) => (
        <g key={v}>
          <line x1={px(v)} x2={px(v)} y1={S.top} y2={S.top + S.h} className="stroke-border" strokeDasharray="2 6" />
          <line x1={S.left} x2={S.left + S.w} y1={py(v)} y2={py(v)} className="stroke-border" strokeDasharray="2 6" />
        </g>
      ))}
      <rect
        x={px(50)}
        y={S.top}
        width={S.w / 2}
        height={S.h / 2}
        className="fill-critical/[0.07] stroke-critical/40"
        strokeDasharray="5 5"
      />
      <text x={px(50) + 12} y={S.top + 22} className={`${MONO} fill-critical`}>
        {d.dangerLabel}
      </text>
      <text x={S.left + S.w} y={S.top + S.h + 34} textAnchor="end" className={`${MONO} fill-muted-foreground`}>
        {d.xLabel}
      </text>
      <text
        x={S.left - 22}
        y={S.top}
        textAnchor="end"
        transform={`rotate(-90 ${S.left - 22} ${S.top})`}
        className={`${MONO} fill-muted-foreground`}
      >
        {d.yLabel}
      </text>
      {d.points.map((p) => {
        const st = elState(ctx, [p.id]);
        const flip = p.x > 70;
        return (
          <g key={p.id} {...elProps(ctx, st, p.id, p.label)}>
            <circle
              cx={px(p.x)}
              cy={py(p.y)}
              r={p.r}
              className={st.sev ? `${FILL_SOFT[st.sev]} ${STROKE[st.sev]}` : "fill-primary/15 stroke-primary/50"}
              strokeWidth={st.isActive ? 2.5 : st.sev ? 1.5 : 1}
            />
            <text
              x={px(p.x) + (flip ? -(p.r + 8) : p.r + 8)}
              y={py(p.y)}
              textAnchor={flip ? "end" : "start"}
              dominantBaseline="central"
              className={`${MONO} ${st.sev ? FILL[st.sev] : "fill-muted-foreground"}`}
            >
              {p.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
