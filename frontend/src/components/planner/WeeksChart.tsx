"use client";

import { addDays } from "@/lib/habitStats";
import { goalColour, mondayOf, PlannerGoal, showDay, Task } from "@/lib/planner";

const WEEKS = 12;

/** Open tasks due in each of the next twelve weeks, one block per task in its goal's colour. */
export function WeeksChart({ tasks, goals, today, onOpen }: { tasks: Task[]; goals: PlannerGoal[]; today: string; onOpen: (t: Task) => void }) {
  const monday = mondayOf(today);
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const from = addDays(monday, i * 7);
    const to = addDays(from, 6);
    return {
      from,
      // Late tasks stay out: this looks ahead.
      list: tasks
        .filter((t) => !t.completedAt && t.date && t.date >= today && t.date >= from && t.date <= to)
        .sort((a, b) => (a.goalId ?? "").localeCompare(b.goalId ?? "")),
    };
  });
  const block = Math.min(22, Math.floor(110 / Math.max(1, ...weeks.map((w) => w.list.length))));
  const grey = weeks.some((w) => w.list.some((t) => !goals.some((g) => g.id === t.goalId)));
  return (
    <>
      <div className="grid grid-cols-12 gap-1.5 items-end pt-4 min-h-32">
        {weeks.map((w, i) => (
          <div key={w.from} className="text-center min-w-0">
            <span className="block text-xs text-muted">{w.list.length || ""}</span>
            <span className="planner-grow flex flex-col gap-px mt-1 border-b border-line-strong" style={{ animationDelay: `${i * 30}ms` }}>
              {w.list.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onOpen(t)}
                  title={`${showDay(t.date!)}: ${t.title}`}
                  aria-label={`${showDay(t.date!)}: ${t.title}`}
                  className="mx-auto w-full max-w-5 rounded-[3px] hover:opacity-75"
                  style={{ height: Math.max(3, block), background: goalColour(goals, t.goalId) }}
                />
              ))}
            </span>
            <span className="block h-4 mt-1 text-[11px] text-muted whitespace-nowrap">{i === 0 ? "Now" : i % 3 === 0 ? showDay(w.from) : ""}</span>
          </div>
        ))}
      </div>
      {grey && <p className="mt-1 text-xs text-muted">Grey tasks belong to no goal.</p>}
    </>
  );
}
