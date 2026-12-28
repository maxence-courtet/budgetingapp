"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getAllHabitLogs, getHabits, logHabit } from "@/lib/api";
import { addDays, doneDatesByHabit } from "@/lib/habitStats";
import { showDay } from "@/lib/planner";
import { failure } from "@/components/planner/usePlanner";
import { HIVE_GOLD } from "@/components/HiveLogo";
import { Card, CardNote } from "@/components/ui/Card";

interface Habit { id: string; name: string }

/** Active habits with their last two weeks, one honeycomb cell a day. Any cell checks that day in or out. */
export function HabitsCard({ today, onError }: { today: string; onError: (message: string) => void }) {
  const [habits, setHabits] = useState<Habit[] | null>(null);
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

  async function check(habit: Habit, day: string) {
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

  if (!habits) return null;
  return (
    <Card title="Habits" side="Two weeks">
      {habits.length ? (
        <ul role="list" className="divide-y divide-line">
          {habits.map((h) => {
            const on = done.get(h.id) ?? new Set<string>();
            const doneToday = on.has(today);
            return (
              <li key={h.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-1 min-h-14 pl-5 pr-3 py-2">
                <span className="flex-1 min-w-0 truncate text-[15px] font-[550] text-fg" title={h.name}>{h.name}</span>
                <span className="order-last sm:order-none basis-full sm:basis-auto flex">
                  {days.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => check(h, d)}
                      aria-pressed={on.has(d)}
                      aria-label={`${h.name}, ${d === today ? "today" : showDay(d)}`}
                      title={d === today ? "Today" : showDay(d)}
                      className="group/day flex items-center justify-center w-[21px] sm:w-[18px] h-8"
                    >
                      <Cell done={on.has(d)} today={d === today} />
                    </button>
                  ))}
                </span>
                <button
                  type="button"
                  onClick={() => check(h, today)}
                  aria-pressed={doneToday}
                  aria-label={`${h.name} done today`}
                  className={`w-28 h-10 shrink-0 rounded-lg border text-sm font-semibold text-fg transition-colors ${doneToday ? "border-transparent bg-surface-2" : "border-line-strong hover:bg-surface-2"}`}
                >
                  {doneToday ? "Done" : "Mark done"}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <CardNote>No active habits. <Link href="/habits" className="underline underline-offset-4 hover:text-fg">Choose some</Link></CardNote>
      )}
    </Card>
  );
}

/** One day: ink when done, and today in the gold of the logo. */
function Cell({ done, today }: { done: boolean; today: boolean }) {
  return (
    <svg width="15" height="17" viewBox="0 0 15 17" aria-hidden="true" className="group-hover/day:opacity-70">
      <polygon
        points="7.5,1 13.8,4.7 13.8,12.3 7.5,16 1.2,12.3 1.2,4.7"
        fill={done ? (today ? HIVE_GOLD : "var(--bar)") : today ? "var(--surface)" : "var(--track)"}
        stroke={today ? (done ? HIVE_GOLD : "#b98207") : "none"}
        strokeWidth="1.4"
      />
    </svg>
  );
}
