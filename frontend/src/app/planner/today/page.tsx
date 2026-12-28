"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getAllHabitLogs, getHabits, logHabit } from "@/lib/api";
import { localISO, plural } from "@/lib/date";
import { addDays, doneDatesByHabit } from "@/lib/habitStats";
import { goalFigure, goalPercent } from "@/lib/goals";
import { goalColour, isInbox, showDay, Task } from "@/lib/planner";
import { readTask } from "@/lib/taskText";
import { LoadingState } from "@/components/ui/LoadingState";
import { LoadFailed } from "@/components/ui/LoadFailed";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { usePreferences } from "@/components/PreferencesProvider";
import { Section } from "@/components/planner/Section";
import { TaskRow } from "@/components/planner/TaskRow";
import { FIELD, PRIMARY } from "@/components/planner/TaskEditor";
import { WeeksChart } from "@/components/planner/WeeksChart";
import { Tick } from "@/components/planner/Tick";
import { useSessions } from "@/components/training/useSessions";
import { failure, usePlanner } from "@/components/planner/usePlanner";

/** What needs doing, in the order it needs doing. A task finished just now stays where it was. */
function groups(tasks: Task[], today: string) {
  const week = addDays(today, 7);
  const dated = tasks.filter((t) => t.date).sort((a, b) => a.date!.localeCompare(b.date!) || Number(b.urgent) - Number(a.urgent));
  return [
    { title: "Late", list: dated.filter((t) => t.date! < today) },
    { title: "Today", list: dated.filter((t) => t.date === today) },
    { title: "Urgent, no day", list: tasks.filter((t) => !t.date && t.urgent) },
    { title: "Next 7 days", list: dated.filter((t) => t.date! > today && t.date! <= week) },
  ].filter((g) => g.list.length || g.title === "Today");
}

export default function TodayPage() {
  const planner = usePlanner();
  const { tasks, current, goals, loading, failed, retry, error, setError, save } = planner;
  const { modules } = usePreferences();
  const [text, setText] = useState("");
  // null = not touched: the day comes from the words, if they end in one.
  const [picked, setPicked] = useState<string | null>(null);
  const today = localISO();
  const training = useSessions(today, today, setError);

  if (loading) return <LoadingState message="Loading your day…" />;
  if (failed) return <LoadFailed what="Your day" onRetry={retry} />;

  const words = readTask(text, today);
  const inbox = tasks.filter((t) => !t.completedAt && isInbox(t)).length;
  const doneToday = tasks.filter((t) => t.completedAt && localISO(new Date(t.completedAt)) === today).length;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const typed = { text, picked };
    // Empty at once, so a second press can't add it twice and the next task can be typed.
    setText("");
    setPicked(null);
    if (!(await save(null, picked === null ? words : { title: text.trim(), date: picked || null }))) {
      setText((now) => now || typed.text);
      setPicked((now) => now ?? typed.picked);
    }
  }

  return (
    <div className="space-y-8">
      <h1 className="text-[26px] font-semibold tracking-tight text-fg">{showDay(today, { weekday: "long", day: "numeric", month: "long" })}</h1>
      {error && <ErrorBanner message={error} onDismiss={() => setError("")} />}

      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        <div className="space-y-6 min-w-0">
          {training.sessions.length > 0 && (
            <Section title="Training" side={<Link href="/planner/training" className="underline underline-offset-4 hover:text-fg">This week</Link>}>
              <ul>
                {training.sessions.map((s) => (
                  <li key={s.id} className="flex items-start gap-3 py-2.5 border-b border-line text-sm">
                    <span className="pt-0.5"><Tick done={s.done} name={s.name} onToggle={(done) => training.toggle(s, done)} /></span>
                    <Link href={`/planner/training?plan=${s.planId}&session=${s.id}`} className="flex-1 min-w-0 flex items-baseline justify-between gap-4 hover:underline underline-offset-4">
                      <span className={s.done ? "line-through text-faint" : "text-fg"}>{s.name}</span>
                      <span className="text-muted">{s.summary}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Section title="To do" side={<Link href="/planner/plan?view=tasks" className="underline underline-offset-4 hover:text-fg">All tasks</Link>}>
            {groups(current, today).map((g) => (
              <div key={g.title}>
                <h3 className="pt-4 pb-1 text-xs font-medium text-muted">{g.title}</h3>
                {g.list.length ? (
                  <ul>{g.list.map((t) => <TaskRow key={t.id} task={t} planner={planner} showDate={g.title !== "Today"} />)}</ul>
                ) : (
                  <p className="py-2.5 text-sm text-muted border-b border-line">{doneToday ? "Nothing left for today." : "Nothing planned for today."}</p>
                )}
              </div>
            ))}
            {(inbox > 0 || doneToday > 0) && (
              <p className="flex gap-5 pt-3 text-sm text-muted">
                {inbox > 0 && <Link href="/planner/plan?view=tasks" className="underline underline-offset-4 hover:text-fg">{plural(inbox, "task")} to sort</Link>}
                {doneToday > 0 && <Link href="/planner/plan?view=done" className="underline underline-offset-4 hover:text-fg">{doneToday} done today</Link>}
              </p>
            )}
          </Section>
          <form onSubmit={add} className="flex flex-wrap gap-2">
            <input aria-label="New task" placeholder="Call mum tomorrow" required maxLength={300} value={text} onChange={(e) => setText(e.target.value)} className={`${FIELD} flex-1 min-w-40`} />
            <input aria-label="Day" type="date" value={picked ?? words.date ?? ""} onChange={(e) => setPicked(e.target.value)} className={`${FIELD} !w-auto`} />
            <button type="submit" disabled={!text.trim()} className={PRIMARY}>Add task</button>
          </form>
        </div>

        <div className="space-y-10 min-w-0">
          <Section title="Goals" side={<Link href="/goals" className="underline underline-offset-4 hover:text-fg">All goals</Link>}>
            {goals.length ? (
              <ul className="pt-2">
                {goals.map((g, i) => (
                  <li key={g.id} className="grid grid-cols-[minmax(0,1fr)_35%_7rem] items-center gap-4 py-1.5 text-sm">
                    <span className="truncate text-fg" title={g.title}>{g.title}</span>
                    <span className={`h-1.5 rounded-full overflow-hidden ${g.progress === null ? "" : "bg-surface-2"}`}>
                      <span
                        className="planner-fill block h-full rounded-full"
                        style={{ width: `${goalPercent(g)}%`, background: goalColour(goals, g.id), animationDelay: `${i * 50}ms` }}
                      />
                    </span>
                    <span className="text-right text-xs text-muted">{goalFigure(g)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-sm text-muted">No active goals. <Link href="/goals" className="underline underline-offset-4 hover:text-fg">Set one</Link></p>
            )}
          </Section>
          <Section title="Next twelve weeks" side="Tasks planned, by goal">
            <WeeksChart tasks={tasks} goals={goals} today={today} />
          </Section>
          {modules.includes("habits") && <Habits today={today} onError={setError} />}
        </div>
      </div>
    </div>
  );
}

/** The last two weeks of each active habit; any square checks that day in or out. */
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
      .catch((e) => onError(failure("Your habits didn’t load", e)));
  }, [today, onError]);

  async function check(habit: { id: string; name: string }, day: string) {
    const completed = !done.get(habit.id)?.has(day);
    const mark = (on: boolean) =>
      setDone((d) => {
        const days = new Set(d.get(habit.id));
        if (on) days.add(day);
        else days.delete(day);
        return new Map(d).set(habit.id, days);
      });
    mark(completed);
    try {
      await logHabit(habit.id, { date: day, completed });
    } catch (e) {
      mark(!completed);
      onError(failure(`“${habit.name}” wasn’t changed`, e));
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
                    const when = d === today ? "today" : showDay(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => check(h, d)}
                        aria-pressed={on.has(d)}
                        aria-label={`${h.name}, ${when}`}
                        title={showDay(d)}
                        className={`block h-4 rounded-[3px] hover:ring-1 hover:ring-fg ${d === today ? "ring-1 ring-line-strong" : ""} ${on.has(d) ? "bg-accent" : "bg-surface-2"}`}
                      />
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
