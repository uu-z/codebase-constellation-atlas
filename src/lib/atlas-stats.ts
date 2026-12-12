import type { Issue, Severity } from "./atlas-types";
import { SEVERITY_ORDER } from "./atlas-types";
import { SAMPLES } from "./sample";

export type Counts = Record<Severity, number>;

export function countIssues(issues: Issue[]): Counts {
  const counts: Counts = { critical: 0, warn: 0, info: 0 };
  for (const issue of issues) counts[issue.severity] += 1;
  return counts;
}

export function worstSeverity(issues: Issue[]): Severity | null {
  let worst: Severity | null = null;
  for (const issue of issues) {
    if (worst === null || SEVERITY_ORDER[issue.severity] < SEVERITY_ORDER[worst]) {
      worst = issue.severity;
    }
  }
  return worst;
}

export function sortIssues(issues: Issue[]): Issue[] {
  return [...issues].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

export function totalCounts(): Counts {
  return countIssues(Object.values(SAMPLES).flatMap((s) => s.issues));
}

/** 100 is clean; each finding costs points by severity. */
export function healthScore(counts: Counts): number {
  const lost = counts.critical * 2.2 + counts.warn * 0.9 + counts.info * 0.3;
  return Math.max(0, Math.round(100 - lost));
}

/** Worst severity drawn on each diagram element. */
export function buildMarks(issues: Issue[]): Record<string, Severity> {
  const marks: Record<string, Severity> = {};
  for (const issue of issues) {
    for (const target of issue.targets) {
      const current = marks[target];
      if (!current || SEVERITY_ORDER[issue.severity] < SEVERITY_ORDER[current]) {
        marks[target] = issue.severity;
      }
    }
  }
  return marks;
}
