// Goal progress for both directions: "reach 10,000 saved" (higher is better) and
// "get down to 76 kg" (lower is better: a startValue above the target).

import { plural } from "./date";

export interface GoalLike {
  targetValue: number | null;
  currentValue: number | null;
  startValue?: number | null;
  tasksDone?: number;
  tasksTotal?: number;
  tasksDue?: number;
  unit?: string | null;
  createdAt?: string;
  deadline?: string | null;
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
export function goalFigure(g: GoalLike): string {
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

export interface Pace {
  /** Where the goal was planned to be today, 0 to 1; null when nothing says. */
  plan: number | null;
  late: boolean;
  /** "2 behind", "On track", "Ahead", "Done"; "No plan" without a deadline or a dated task. */
  word: string;
}

/** Differences under 5% of the way still count as on track: a measured value moves in steps. */
const SLACK = 0.05;

/**
 * Where a goal is against its plan. With a target, the plan is a straight line from the day it was made to its deadline.
 * Without one, it is the days its tasks were planned for.
 */
export function goalPace(g: GoalLike, now = Date.now()): Pace {
  const at = g.progress ?? 0;
  if (at >= 1) return { plan: null, late: false, word: "Done" };
  if (g.targetValue == null) {
    if (!g.tasksTotal) return { plan: null, late: false, word: "No plan" };
    const gap = (g.tasksDone ?? 0) - (g.tasksDue ?? 0);
    return { plan: (g.tasksDue ?? 0) / g.tasksTotal, late: gap < 0, word: gap < 0 ? `${-gap} behind` : gap > 0 ? "Ahead" : "On track" };
  }
  if (!g.deadline || !g.createdAt) return { plan: null, late: false, word: "No plan" };
  const from = Date.parse(g.createdAt);
  const days = Date.parse(g.deadline) - from;
  const plan = days > 0 ? Math.min(1, Math.max(0, (now - from) / days)) : 1;
  const gap = at - plan;
  if (Math.abs(gap) <= SLACK && plan < 1) return { plan, late: false, word: "On track" };
  if (gap > 0) return { plan, late: false, word: "Ahead" };
  const short = -gap * Math.abs(g.targetValue - (g.startValue ?? 0));
  return { plan, late: true, word: `${short >= 1000 ? `${fmtNum(Math.round(short / 100) / 10)}k` : fmtNum(Math.round(short * (short < 10 ? 10 : 1)) / (short < 10 ? 10 : 1))} behind` };
}
