import type { GridDiagram } from "@/lib/atlas-types";
import { diagramSize, GRID, gridCellW } from "./layout";
import { elProps, elState, FILL, FILL_SOFT, MONO, STROKE, type MarkCtx } from "./marks";

export function GridView({ d, ctx }: { d: GridDiagram; ctx: MarkCtx }) {
  const { width, height } = diagramSize(d);
  const cw = gridCellW(d);
  const ch = GRID.cellH;
  const x0 = GRID.pad + GRID.headW;
  const y0 = GRID.pad + GRID.headH;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <text x={GRID.pad} y={y0 - 16} className={`${MONO} fill-muted-foreground`}>
        {d.rowTitle} ↓
      </text>
      <text x={x0} y={GRID.pad + 14} className={`${MONO} fill-muted-foreground`}>
        {d.colTitle} →
      </text>

      {d.cols.map((col, c) => {
        const st = elState(ctx, [`col:${c}`]);
        return (
          <g key={col} {...elProps(ctx, st, `col:${c}`, col)}>
            <rect
              x={x0 + c * cw}
              y={y0}
              width={cw}
              height={d.rows.length * ch}
              fill="transparent"
              pointerEvents="none"
            />
            <text
              x={x0 + c * cw + cw / 2}
              y={y0 - 16}
              textAnchor="middle"
              className={`${MONO} ${st.sev ? FILL[st.sev] : "fill-foreground"}`}
            >
              {col}
            </text>
          </g>
        );
      })}

      {d.rows.map((row, r) => {
        const st = elState(ctx, [`row:${r}`]);
        return (
          <g key={row} {...elProps(ctx, st, `row:${r}`, row)}>
            <rect
              x={x0}
              y={y0 + r * ch}
              width={d.cols.length * cw}
              height={ch}
              fill="transparent"
              pointerEvents="none"
            />
            <text
              x={x0 - 14}
              y={y0 + r * ch + ch / 2}
              textAnchor="end"
              dominantBaseline="central"
              className={`${MONO} ${st.sev ? FILL[st.sev] : "fill-foreground"}`}
            >
              {row}
            </text>
          </g>
        );
      })}

      {d.rows.map((row, r) =>
        d.cols.map((col, c) => {
          const id = `${r}:${c}`;
          const cell = d.cells[id];
          const st = elState(ctx, [id, `row:${r}`, `col:${c}`]);
          const onDiagonal = d.diagonal === true && r === c;
          const text = cell?.text ?? (onDiagonal ? "" : (d.emptyText ?? ""));
          const boxClass = st.sev
            ? `${FILL_SOFT[st.sev]} ${STROKE[st.sev]}`
            : onDiagonal
              ? "fill-muted stroke-border"
              : cell?.tone === "on"
                ? "fill-primary/10 stroke-primary/40"
                : cell
                  ? "fill-card/60 stroke-border/70"
                  : "fill-transparent stroke-border";
          const textClass = st.sev
            ? FILL[st.sev]
            : cell?.tone === "on"
              ? cell.text === "●"
                ? "fill-primary"
                : "fill-foreground"
              : "fill-muted-foreground/70";
          return (
            <g key={id} {...elProps(ctx, st, id, `${row} × ${col}`)}>
              <rect
                x={x0 + c * cw + 2}
                y={y0 + r * ch + 2}
                width={cw - 4}
                height={ch - 4}
                rx={4}
                className={boxClass}
                strokeWidth={st.isActive ? 2.5 : st.sev ? 1.5 : 1}
                strokeDasharray={!cell && !onDiagonal && d.emptyText ? "4 4" : undefined}
              />
              <text
                x={x0 + c * cw + cw / 2}
                y={y0 + r * ch + ch / 2}
                textAnchor="middle"
                dominantBaseline="central"
                className={`${MONO} ${textClass}`}
              >
                {text}
              </text>
            </g>
          );
        }),
      )}
    </svg>
  );
}
