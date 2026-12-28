import prisma from "./prisma";

interface Measured {
  id: string;
  targetValue: number | null;
  currentValue: number | null;
  startValue: number | null;
}

/**
 * How far a goal is, 0 to 1. With a target: where the measured value sits between the start (0 unless set) and the
 * target, in either direction. Without one: the share of its tasks that are done. null = nothing to measure yet.
 * Every page and tool shows this number, so a goal never reads differently in two places.
 */
export function goalProgress(g: Omit<Measured, "id">, tasksDone: number, tasksTotal: number): number | null {
  const start = g.startValue ?? 0;
  if (g.targetValue != null && g.targetValue !== start) {
    return Math.min(1, Math.max(0, ((g.currentValue ?? 0) - start) / (g.targetValue - start)));
  }
  return tasksTotal ? tasksDone / tasksTotal : null;
}

/** Adds tasksDone, tasksTotal, tasksDue (planned for a day before today) and progress to goals of this user. */
export async function withProgress<G extends Measured>(userId: string, goals: G[]) {
  const where = { userId, goalId: { in: goals.map((g) => g.id) } };
  const today = new Date(new Date().toISOString().slice(0, 10));
  const [counts, due] = await Promise.all([
    prisma.task.groupBy({ by: ["goalId"], where, _count: { _all: true, completedAt: true } }),
    prisma.task.groupBy({ by: ["goalId"], where: { ...where, date: { lt: today } }, _count: { _all: true } }),
  ]);
  const dueByGoal = new Map(due.map((c) => [c.goalId, c._count._all]));
  const byGoal = new Map(counts.map((c) => [c.goalId, c._count]));
  return goals.map((g) => {
    const tasksDone = byGoal.get(g.id)?.completedAt ?? 0;
    const tasksTotal = byGoal.get(g.id)?._all ?? 0;
    return { ...g, tasksDone, tasksTotal, tasksDue: dueByGoal.get(g.id) ?? 0, progress: goalProgress(g, tasksDone, tasksTotal) };
  });
}
