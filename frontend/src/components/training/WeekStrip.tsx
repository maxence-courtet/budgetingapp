"use client";

import { Card } from "@/components/ui/Card";
import { Plan, sessionCounts, volumes } from "@/lib/training";
import { dateIn } from "@/lib/training";
import { showDay } from "@/lib/planner";

/** The whole plan as one bar per week, planned and done; a week opens when it is picked. */
export function WeekStrip({ plan, week, onPick }: { plan: Plan; week: number; onPick: (week: number) => void }) {
  const v = volumes(plan).find((x) => x.planned.some(Boolean)) ?? sessionCounts(plan);
  const most = Math.max(1, ...v.planned, ...v.logged);
  const unit = v.unit || "sessions";
  return (
    <Card title={v.unit ? `${v.name} each week` : "Sessions each week"} side={v.unit || undefined} className="mb-4">
      <div className="px-5 pt-4 pb-4">
        <div className="grid gap-1 sm:gap-2" style={{ gridTemplateColumns: `repeat(${plan.weeks}, minmax(0, 1fr))` }}>
          {v.planned.map((planned, i) => {
            const w = i + 1;
            const logged = v.logged[i];
            const label = plan.settings.weeks?.[w]?.label;
            const text = `Week ${w}, from ${showDay(dateIn(plan, w, 0))}: ${planned} ${unit} planned${logged ? `, ${logged} done` : ""}${label ? `. ${label}` : ""}`;
            return (
              <button key={w} type="button" onClick={() => onPick(w)} aria-current={w === week ? "true" : undefined} aria-label={text} title={text} className="group min-w-0 text-center">
                <span className={`hidden sm:block h-5 text-[13px] ${w === week ? "font-semibold text-fg" : "text-muted"}`}>{logged || planned || ""}</span>
                <span className="relative block h-32 border-b border-line-strong">
                  <span className="planner-grow absolute inset-x-0 bottom-0 rounded-t-[4px] bg-plan group-hover:brightness-95" style={{ height: `${(planned / most) * 100}%` }} />
                  <span className="planner-grow absolute inset-x-0 bottom-0 rounded-t-[4px] bg-[var(--chart-1)]" style={{ height: `${(logged / most) * 100}%` }} />
                </span>
                <span className={`block mt-1.5 py-0.5 text-[13px] rounded-md ${w === week ? "bg-surface-2 font-semibold text-fg" : "text-muted group-hover:text-fg"}`}>{w}</span>
              </button>
            );
          })}
        </div>
        <ul role="list" className="mt-3 flex gap-5 text-sm text-muted">
          <li className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-[2px] bg-[var(--chart-1)]" />Done</li>
          <li className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-[2px] bg-plan" />Planned</li>
        </ul>
      </div>
    </Card>
  );
}
