import { Figure, Figures } from "@/components/ui/Figures";
import { localISO } from "@/lib/date";
import { showDay } from "@/lib/planner";
import { currentWeek, Plan, volumes } from "@/lib/training";

/** The week in three figures: what adds up over it (distance, mostly), its sessions, and what comes next. */
export function WeekFigures({ plan, week }: { plan: Plan; week: number }) {
  const today = localISO();
  const sessions = plan.sessions.filter((s) => s.week === week && s.date);
  const done = sessions.filter((s) => s.done).length;
  const volume = volumes(plan).find((v) => v.planned.some(Boolean));
  const next = sessions.filter((s) => !s.done && s.date! >= today).sort((a, b) => a.date!.localeCompare(b.date!))[0];
  const when = week === currentWeek(plan, today) ? "this week" : `in week ${week}`;
  const count: Figure = { name: volume ? "Sessions" : `Sessions ${when}`, value: `${done} of ${sessions.length}`, note: "done" };
  return (
    <Figures
      items={[
        ...(volume ? [{ name: `${volume.name} ${when}`, value: `${volume.logged[week - 1]} ${volume.unit}`, note: `of ${volume.planned[week - 1]} ${volume.unit} planned` }] : []),
        count,
        ...(next ? [{ name: "Next session", value: next.name, note: next.date === today ? "Today" : showDay(next.date!, { weekday: "long", day: "numeric", month: "short" }) }] : []),
      ]}
    />
  );
}
