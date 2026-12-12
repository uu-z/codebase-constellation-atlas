import type { FlameDiagram, SequenceDiagram, WaterfallDiagram } from "@/lib/atlas-types";
import { diagramSize, FLAME, SEQ, WF } from "./layout";
import { elProps, elState, FILL, FILL_SOFT, MONO, STROKE, type MarkCtx } from "./marks";

export function SequenceView({ d, ctx }: { d: SequenceDiagram; ctx: MarkCtx }) {
  const { width, height } = diagramSize(d);
  const xOf = (id: string) => SEQ.x0 + Math.max(0, d.actors.findIndex((a) => a.id === id)) * SEQ.gap;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <defs>
        {(["none", "critical", "warn", "info"] as const).map((name) => (
          <marker
            key={name}
            id={`seq-${name}`}
            viewBox="0 0 10 10"
            refX={9}
            refY={5}
            markerWidth={7}
            markerHeight={7}
            orient="auto"
          >
            <path d="M0 0L10 5L0 10z" className={name === "none" ? "fill-primary/70" : FILL[name]} />
          </marker>
        ))}
      </defs>
      {d.actors.map((a) => (
        <g key={a.id}>
          <line
            x1={xOf(a.id)}
            x2={xOf(a.id)}
            y1={60}
            y2={height - 10}
            className="stroke-border"
            strokeDasharray="4 5"
          />
          <rect x={xOf(a.id) - 65} y={20} width={130} height={40} rx={6} className="fill-card stroke-primary/45" />
          <text
            x={xOf(a.id)}
            y={40}
            textAnchor="middle"
            dominantBaseline="central"
            className={`${MONO} fill-foreground`}
          >
            {a.label}
          </text>
        </g>
      ))}
      {d.messages.map((m, i) => {
        const st = elState(ctx, [m.id]);
        const y = SEQ.top + i * SEQ.step;
        const x1 = xOf(m.from);
        const x2 = xOf(m.to);
        const dir = x2 > x1 ? 1 : -1;
        const label = `${i + 1}. ${m.label}`;
        return (
          <g key={m.id} {...elProps(ctx, st, m.id, m.label)}>
            <rect
              x={Math.min(x1, x2)}
              y={y - 26}
              width={Math.abs(x2 - x1)}
              height={34}
              fill="transparent"
            />
            <line
              x1={x1 + dir * 2}
              x2={x2 - dir * 4}
              y1={y}
              y2={y}
              className={st.sev ? STROKE[st.sev] : "stroke-primary/60"}
              strokeWidth={st.isActive ? 2.5 : st.sev ? 1.75 : 1.25}
              strokeDasharray={m.dashed ? "5 4" : undefined}
              markerEnd={`url(#seq-${st.sev ?? "none"})`}
            />
            <text
              x={(x1 + x2) / 2}
              y={y - 11}
              textAnchor="middle"
              className={`${MONO} stroke-background ${st.sev ? FILL[st.sev] : "fill-foreground"}`}
              strokeWidth={5}
              paintOrder="stroke"
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function WaterfallView({ d, ctx }: { d: WaterfallDiagram; ctx: MarkCtx }) {
  const { width, height } = diagramSize(d);
  const t0 = WF.pad + WF.labelW;
  const scale = WF.timeW / d.total;
  const ticks: number[] = [];
  for (let t = 0; t <= d.total; t += 200) ticks.push(t);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line
            x1={t0 + t * scale}
            x2={t0 + t * scale}
            y1={WF.top - 12}
            y2={height - WF.pad}
            className="stroke-border"
            strokeDasharray="2 5"
          />
          <text
            x={t0 + t * scale}
            y={WF.top - 22}
            textAnchor="middle"
            className="fill-muted-foreground font-mono text-[11px]"
          >
            {t} ms
          </text>
        </g>
      ))}
      {d.spans.map((s, i) => {
        const st = elState(ctx, [s.id]);
        const y = WF.top + i * WF.rowH;
        const x = t0 + s.start * scale;
        const w = Math.max(3, s.dur * scale);
        return (
          <g key={s.id} {...elProps(ctx, st, s.id, s.label)}>
            <rect x={WF.pad} y={y} width={width - WF.pad * 2} height={WF.rowH} fill="transparent" />
            <text
              x={WF.pad + s.depth * 16}
              y={y + WF.rowH / 2}
              dominantBaseline="central"
              className={`${MONO} ${st.sev ? FILL[st.sev] : s.depth === 0 ? "fill-foreground" : "fill-muted-foreground"}`}
            >
              {s.label}
            </text>
            <rect
              x={x}
              y={y + 6}
              width={w}
              height={WF.rowH - 12}
              rx={3}
              className={st.sev ? FILL[st.sev] : s.depth === 0 ? "fill-primary/30" : "fill-primary/70"}
            />
            <text
              x={x + w + 8}
              y={y + WF.rowH / 2}
              dominantBaseline="central"
              className="fill-muted-foreground font-mono text-[11px]"
            >
              {s.dur} ms
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const textWidth = (s: string) =>
  [...s].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 12.5 : 7.3), 0);

function fitLabel(label: string, room: number): string {
  if (textWidth(label) <= room) return label;
  let out = "";
  for (const ch of label) {
    if (textWidth(`${out}${ch}…`) > room) break;
    out += ch;
  }
  return out.length >= 2 ? `${out}…` : "";
}

export function FlameView({ d, ctx }: { d: FlameDiagram; ctx: MarkCtx }) {
  const { width, height } = diagramSize(d);
  const unit = FLAME.width / 100;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <text x={FLAME.pad} y={26} className={`${MONO} fill-muted-foreground`}>
        宽度 = 占用的 CPU 时间 · 越往下调用越深
      </text>
      {d.frames.map((f) => {
        const st = elState(ctx, [f.id]);
        const x = FLAME.pad + f.start * unit;
        const y = FLAME.top + f.depth * FLAME.rowH;
        const w = f.width * unit - 2;
        const full = `${f.label} · ${f.width}%`;
        const shown = fitLabel(full, w - 16) || fitLabel(f.label, w - 16);
        return (
          <g key={f.id} {...elProps(ctx, st, f.id, full)}>
            <title>{full}</title>
            <rect
              x={x}
              y={y}
              width={w}
              height={FLAME.rowH - 3}
              rx={3}
              className={st.sev ? `${FILL_SOFT[st.sev]} ${STROKE[st.sev]}` : "fill-primary/10 stroke-primary/35"}
              strokeWidth={st.isActive ? 2.5 : st.sev ? 1.5 : 1}
            />
            <text
              x={x + 8}
              y={y + (FLAME.rowH - 3) / 2}
              dominantBaseline="central"
              className={`${MONO} ${st.sev ? FILL[st.sev] : "fill-foreground"}`}
            >
              {shown}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
