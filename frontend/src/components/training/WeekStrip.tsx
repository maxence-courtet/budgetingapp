"use client";

import { Plan, sessionCounts, volumes } from "@/lib/training";
import { dateIn } from "@/lib/training";
import { showDay } from "@/lib/planner";

/** The whole plan as one bar per week, planned and done; a week opens when it is picked. */
export function WeekStrip({ plan, week, onPick }: { plan: Plan; week: number; onPick: (week: number) => void }) {
  const v = volumes(plan).find((x) => x.planned.some(Boolean)) ?? sessionCounts(plan);
  const most = Math.max(1, ...v.planned, ...v.logged);
  const unit = v.unit || "sessions";
  return (
    <div>
      <div className="grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${plan.weeks}, minmax(0, 1fr))` }}>
        {v.planned.map((planned, i) => {
          const w = i + 1;
          const logged = v.logged[i];
          const label = plan.settings.weeks?.[w]?.label;
          const text = `Week ${w}, from ${showDay(dateIn(plan, w, 0))}: ${planned} ${unit} planned${logged ? `, ${logged} done` : ""}${label ? `. ${label}` : ""}`;
          return (
            <button key={w} type="button" onClick={() => onPick(w)} aria-current={w === week ? "true" : undefined} aria-label={text} title={text} className="group min-w-0 text-center">
              <span className="relative block h-14 border-b border-line-strong">
                <span className="absolute inset-x-0 bottom-0 rounded-t-[4px] bg-line group-hover:bg-line-strong" style={{ height: `${(planned / most) * 100}%` }} />
                <span className="absolute inset-x-[20%] bottom-0 rounded-t-[4px] bg-accent" style={{ height: `${(logged / most) * 100}%` }} />
              </span>
              <span className={`block mt-1 py-0.5 text-xs border-b-2 ${w === week ? "border-fg font-semibold text-fg" : "border-transparent text-muted group-hover:text-fg"}`}>{w}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted">{v.unit ? `${v.name}, ${v.unit} a week` : "Sessions a week"}: grey is planned, colour is done.</p>
    </div>
  );
}
