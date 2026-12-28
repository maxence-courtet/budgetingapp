// Goal progress for both directions: "reach 10,000 saved" (higher is better) and
// "get down to 76 kg" (lower is better: a startValue above the target).

import { plural } from "./date";

export interface GoalLike {
  targetValue: number | null;
  currentValue: number | null;
  startValue?: number | null;
  tasksDone?: number;
  tasksTotal?: number;
  /** 0 to 1 from the server (services/goalProgress.ts), null when there is nothing to measure yet. */
  progress?: number | null;
}

export function isDecreasing(g: GoalLike): boolean {
  return g.targetValue != null && g.startValue != null && g.startValue > g.targetValue;
}

/** Where `value` sits between the start (0) and the target (1), clamped to [0, 1]. */
export function fraction(g: GoalLike, value: number): number {
  const start = g.startValue ?? 0;
  const raw = g.targetValue != null ? (value - start) / (g.targetValue - start) : 0;
  return Math.min(1, Math.max(0, Number.isFinite(raw) ? raw : 0));
}

export function goalPercent(g: GoalLike): number {
  return Math.round((g.progress ?? 0) * 100);
}

/** The figure beside a goal's bar: its measured value, or its tasks when it has no target. */
export function goalFigure(g: GoalLike & { unit?: string | null }): string {
  if (g.targetValue == null) return g.tasksTotal ? `${g.tasksDone} of ${plural(g.tasksTotal, "task")}` : "No tasks yet";
  const between = isDecreasing(g) ? "→" : "/";
  return `${fmtNum(g.currentValue)} ${between} ${fmtNum(g.targetValue)}${g.unit ? ` ${g.unit}` : ""}`;
}

/** Has the goal's current value passed this milestone's target (in the goal's direction)? */
export function milestoneReached(g: GoalLike, milestoneTarget: number | null): boolean {
  if (milestoneTarget == null || g.targetValue == null) return false;
  const current = g.currentValue ?? 0;
  return isDecreasing(g) ? current <= milestoneTarget : current >= milestoneTarget;
}

/** 1234.5 → "1,234.5"; floating noise like 49.99999999999999 → "50". */
export function fmtNum(n: number | null | undefined): string {
  return (n ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
}
