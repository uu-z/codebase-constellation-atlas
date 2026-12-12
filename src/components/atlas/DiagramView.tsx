import type { Diagram } from "@/lib/atlas-types";
import { GraphView } from "./GraphView";
import { GridView } from "./GridView";
import type { MarkCtx } from "./marks";
import { ScatterView } from "./ScatterView";
import { FlameView, SequenceView, WaterfallView } from "./TimeViews";

/** One renderer per visual form; every diagram in the matrix reuses one of these. */
export function DiagramView({ d, ctx }: { d: Diagram; ctx: MarkCtx }) {
  switch (d.kind) {
    case "graph":
      return <GraphView d={d} ctx={ctx} />;
    case "grid":
      return <GridView d={d} ctx={ctx} />;
    case "sequence":
      return <SequenceView d={d} ctx={ctx} />;
    case "waterfall":
      return <WaterfallView d={d} ctx={ctx} />;
    case "flame":
      return <FlameView d={d} ctx={ctx} />;
    case "scatter":
      return <ScatterView d={d} ctx={ctx} />;
  }
}
