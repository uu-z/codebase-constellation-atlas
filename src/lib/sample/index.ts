import type { DiagramSample } from "../atlas-types";
import { depGraph, depMatrix, onion } from "./a-structure";
import { decision, flow, sequence, stateGraph, stateMatrix } from "./b-behavior";
import { erd } from "./c-data";
import { flame, waterfall } from "./d-performance";
import { blast, permission } from "./e-reliability";
import { hotspot } from "./f-evolution";
import { routes } from "./g-product";

export const PROJECT_NAME = "shopcore";
export const PROJECT_DESC = "电商订单系统（示例项目）";

/** Keyed by matrix cell id. */
export const SAMPLES: Record<string, DiagramSample> = {
  "dep-graph": depGraph,
  "dep-matrix": depMatrix,
  onion,
  "state-graph": stateGraph,
  "state-matrix": stateMatrix,
  flow,
  decision,
  sequence,
  erd,
  waterfall,
  flame,
  blast,
  permission,
  hotspot,
  routes,
};

export function getSample(id: string): DiagramSample | undefined {
  return SAMPLES[id];
}
