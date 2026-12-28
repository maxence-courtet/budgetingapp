"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getAllHabitLogs, getHabits, logHabit } from "@/lib/api";
import { localISO } from "@/lib/date";
import { addDays, doneDatesByHabit } from "@/lib/habitStats";
import { goalColour, showDay, Task } from "@/lib/planner";
import { LoadingState } from "@/components/ui/LoadingState";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { usePreferences } from "@/components/PreferencesProvider";
import { Section } from "@/components/planner/Section";
import { TaskRow } from "@/components/planner/TaskRow";
import { FIELD, PRIMARY, TaskEditor } from "@/components/planner/TaskEditor";
import { WeeksChart } from "@/components/planner/WeeksChart";
import { usePlanner } from "@/components/planner/usePlanner";

/** Late and today first, then the coming week, then urgent tasks without a day. */
function agenda(tasks: Task[], today: string) {
  const week = addDays(today, 7);
  const rank = (t: Task) => (t.date ? (t.date <= today ? 0 : t.date <= week ? 1 : 9) : t.urgent ? 2 : 9);
  return tasks
    .filter((t) => rank(t) < 9)
    .sort((a, b) => rank(a) - rank(b) || (a.date ?? "").localeCompare(b.date ?? "") || Number(b.urgent) - Number(a.urgent));
}

export default function TodayPage() {
  const planner = usePlanner();
  const { tasks, goals, loading, error, setError, save } = planner;
  const { modules } = usePreferences();
  const [editing, setEditing] = useState<Partial<Task> | null>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const today = localISO();

  if (loading) return <LoadingState message="Loading your day..." />;

  const list = agenda(tasks, today);
  const inbox = tasks.filter((t) => !t.completedAt && !t.date && !t.goalId && !t.projectId && !t.urgent).length;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (await save(null, { title, date: date || null })) {
      setTitle("");
      setDate("");
    }
  }

  return (
    <div className="space-y-8">
      <h1 className="text-[26px] font-semibold tracking-tight text-fg">{showDay(today, { weekday: "long", day: "numeric", month: "long" })}</h1>
      {error && !editing && <ErrorBanner message={error} onDismiss={() => setError("")} />}

      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        <div className="space-y-6 min-w-0">
          <Section title="To do" side={<Link href="/planner/plan?view=tasks" className="underline underline-offset-4 hover:text-fg">All tasks</Link>}>
            {list.length ? (
              <ul>
                {list.map((t) => <TaskRow key={t.id} task={t} onToggle={(done) => save(t.id, { done })} onEdit={() => setEditing(t)} />)}
              </ul>
            ) : (
              <p className="py-4 text-sm text-muted">Nothing is waiting this week.</p>
            )}
            {inbox > 0 && (
              <p className="pt-3 text-sm text-muted">
                <Link href="/planner/plan?view=tasks" className="underline underline-offset-4 hover:text-fg">{inbox} in the inbox</Link>, without a day or a goal.
              </p>
            )}
          </Section>
          <form onSubmit={add} className="flex flex-wrap gap-2">
            <input aria-label="New task" placeholder="Add a task" required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} className={`${FIELD} flex-1 min-w-40`} />
            <input aria-label="Day" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${FIELD} !w-auto`} />
            <button type="submit" disabled={!title.trim()} className={PRIMARY}>Add</button>
          </form>
        </div>

        <div className="space-y-10 min-w-0">
          <Section title="Goals" side="Tasks done">
            {goals.length ? (
              <ul className="pt-2">
                {goals.map((g, i) => (
                  <li key={g.id} className="grid grid-cols-[minmax(0,1fr)_40%_4rem] items-center gap-4 py-1.5 text-sm">
                    <span className="truncate text-fg" title={g.title}>{g.title}</span>
                    <span className="h-1.5 rounded-full bg-surface-2 overflow-hidden">
                      <span
                        className="planner-fill block h-full rounded-full"
                        style={{ width: `${g.tasksTotal ? (g.tasksDone / g.tasksTotal) * 100 : 0}%`, background: goalColour(goals, g.id), animationDelay: `${i * 50}ms` }}
                      />
                    </span>
                    <span className="text-right text-xs text-muted">{g.tasksTotal ? `${g.tasksDone} of ${g.tasksTotal}` : "No tasks"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-sm text-muted">No active goals. <Link href="/goals" className="underline underline-offset-4 hover:text-fg">Set one</Link></p>
            )}
          </Section>
          <Section title="Next twelve weeks" side="Tasks planned, by goal">
            <WeeksChart tasks={tasks} goals={goals} today={today} onOpen={setEditing} />
          </Section>
          {modules.includes("habits") && <Habits today={today} onError={setError} />}
        </div>
      </div>
      {editing && <TaskEditor task={editing} planner={planner} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** The last two weeks of each active habit; today's square checks it in. */
function Habits({ today, onError }: { today: string; onError: (message: string) => void }) {
  const [habits, setHabits] = useState<{ id: string; name: string }[]>([]);
  const [done, setDone] = useState<Map<string, Set<string>>>(new Map());
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));

  useEffect(() => {
    Promise.all([getHabits(), getAllHabitLogs({ dateFrom: addDays(today, -13), dateTo: today })])
      .then(([list, logs]) => {
        setHabits(list.filter((h: { active: boolean }) => h.active !== false));
        setDone(doneDatesByHabit(logs.map((l: { date: string }) => ({ ...l, date: l.date.slice(0, 10) }))));
      })
      .catch((e) => onError(e.message));
  }, [today, onError]);

  async function checkIn(id: string) {
    try {
      await logHabit(id, { date: today, completed: true });
      setDone((d) => new Map(d).set(id, new Set([...(d.get(id) ?? []), today])));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't check in the habit");
    }
  }

  return (
    <Section title="Habits" side="Two weeks">
      {habits.length ? (
        <ul className="pt-2">
          {habits.map((h) => {
            const on = done.get(h.id) ?? new Set<string>();
            return (
              <li key={h.id} className="grid grid-cols-[minmax(0,1fr)_60%_1.5rem] items-center gap-4 py-1.5 text-sm">
                <span className="truncate text-fg" title={h.name}>{h.name}</span>
                <span className="grid grid-cols-14 gap-[3px]">
                  {days.map((d) => {
                    const cell = `block h-4 rounded-[3px] ${on.has(d) ? "bg-[#00b894]" : "bg-surface-2"}`;
                    return d === today ? (
                      <button key={d} type="button" disabled={on.has(d)} onClick={() => checkIn(h.id)} aria-label={on.has(d) ? `${h.name}: done today` : `Check in ${h.name} for today`} className={`${cell} ring-1 ring-line-strong enabled:hover:ring-fg`} />
                    ) : (
                      <span key={d} title={showDay(d)} className={cell} />
                    );
                  })}
                </span>
                <span className="text-right text-xs text-muted">{days.filter((d) => on.has(d)).length}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-4 text-sm text-muted">No active habits. <Link href="/habits" className="underline underline-offset-4 hover:text-fg">Choose some</Link></p>
      )}
    </Section>
  );
}
