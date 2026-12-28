"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { localISO } from "@/lib/date";
import { addDays } from "@/lib/habitStats";
import { mondayOf, showDay, Task, taskParent } from "@/lib/planner";
import { LoadingState } from "@/components/ui/LoadingState";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Section } from "@/components/planner/Section";
import { TaskCheck, TaskRow } from "@/components/planner/TaskRow";
import { TaskEditor, PRIMARY } from "@/components/planner/TaskEditor";
import { usePlanner, Planner } from "@/components/planner/usePlanner";

const VIEWS = [
  { id: "week", label: "Week" },
  { id: "tasks", label: "All tasks" },
];

export default function PlanPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading your plan..." />}>
      <Plan />
    </Suspense>
  );
}

function Plan() {
  const planner = usePlanner();
  const [editing, setEditing] = useState<Partial<Task> | null>(null);
  const view = useSearchParams().get("view") === "tasks" ? "tasks" : "week";

  if (planner.loading) return <LoadingState message="Loading your plan..." />;
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <h1 className="text-[26px] font-semibold tracking-tight text-fg mr-auto">Plan</h1>
        <nav aria-label="View" className="flex gap-4 text-sm">
          {VIEWS.map((v) => (
            <Link
              key={v.id}
              href={`/planner/plan?view=${v.id}`}
              aria-current={v.id === view ? "page" : undefined}
              className={`py-1 border-b-2 ${v.id === view ? "border-fg text-fg font-medium" : "border-transparent text-muted hover:text-fg"}`}
            >
              {v.label}
            </Link>
          ))}
        </nav>
        <button type="button" onClick={() => setEditing({})} className={`${PRIMARY} flex items-center gap-1.5`}>
          <Plus size={16} aria-hidden="true" /> New task
        </button>
      </div>
      {planner.error && !editing && <ErrorBanner message={planner.error} onDismiss={() => planner.setError("")} />}
      {view === "week" ? <Week planner={planner} onEdit={setEditing} /> : <AllTasks planner={planner} onEdit={setEditing} />}
      {editing && <TaskEditor task={editing} planner={planner} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Seven days side by side. An undated task is planned by picking it, then the day. */
function Week({ planner, onEdit }: { planner: Planner; onEdit: (t: Partial<Task>) => void }) {
  const { tasks, save } = planner;
  const today = localISO();
  const [shift, setShift] = useState(0);
  const [picked, setPicked] = useState<Task | null>(null);
  const monday = addDays(mondayOf(today), shift * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const loose = tasks.filter((t) => !t.date && !t.completedAt);

  async function place(day: string) {
    if (picked && (await save(picked.id, { date: day }))) setPicked(null);
  }

  return (
    <>
      <div>
        <div className="flex items-center gap-2 mb-3 text-sm text-muted">
          <button type="button" onClick={() => setShift(shift - 1)} aria-label="Week before" className="w-8 h-8 -ml-2 flex items-center justify-center hover:text-fg"><ChevronLeft size={18} aria-hidden="true" /></button>
          <span className="min-w-36 text-center" aria-live="polite">{showDay(days[0])} to {showDay(days[6])}</span>
          <button type="button" onClick={() => setShift(shift + 1)} aria-label="Week after" className="w-8 h-8 flex items-center justify-center hover:text-fg"><ChevronRight size={18} aria-hidden="true" /></button>
          {shift !== 0 && <button type="button" onClick={() => setShift(0)} className="underline underline-offset-4 hover:text-fg">This week</button>}
        </div>
        <div className="grid sm:grid-cols-7 border-y border-line sm:divide-x divide-line">
          {days.map((d) => (
            <section
              key={d}
              aria-label={showDay(d, { weekday: "long", day: "numeric", month: "long" })}
              className={`group/day flex flex-col min-w-0 px-2 pt-2 pb-3 sm:min-h-72 border-t-2 ${d === today ? "border-t-[#257de0]" : "border-t-transparent"}`}
            >
              <header className="flex items-baseline justify-between mb-2">
                <span className={`text-xl font-semibold ${d < today ? "text-faint" : "text-fg"}`}>{showDay(d, { day: "numeric" })}</span>
                <span className="text-xs text-muted">{showDay(d, { weekday: "short" })}</span>
              </header>
              <ul>
                {tasks.filter((t) => t.date === d).map((t) => (
                  <li key={t.id} className="flex gap-2 py-2 border-t border-line">
                    <TaskCheck task={t} onToggle={(done) => save(t.id, { done })} />
                    <button type="button" onClick={() => onEdit(t)} className="min-w-0 text-left text-[13px] leading-snug">
                      <span className={`block break-words ${t.completedAt ? "line-through text-faint" : t.date! < today ? "text-loss" : "text-fg"}`}>{t.title}</span>
                      <span className="block text-xs text-muted break-words">{taskParent(t)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {picked ? (
                d >= today && <button type="button" onClick={() => place(d)} className="mt-auto h-9 rounded-md bg-[#1b64be] text-white text-xs font-medium hover:opacity-85">Put it here</button>
              ) : (
                <button
                  type="button"
                  onClick={() => onEdit({ date: d })}
                  aria-label={`Add a task on ${showDay(d, { weekday: "long" })}`}
                  className="mt-auto h-8 flex items-center justify-center text-faint sm:opacity-0 group-hover/day:opacity-100 focus:opacity-100 hover:text-fg"
                >
                  <Plus size={16} aria-hidden="true" />
                </button>
              )}
            </section>
          ))}
        </div>
      </div>
      <Section title="Not planned yet" side={picked ? <button type="button" onClick={() => setPicked(null)} className="underline underline-offset-4">Cancel</button> : loose.length ? "Pick one, then choose a day" : ""}>
        {loose.length ? (
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8">
            {loose.map((t) => (
              <li key={t.id} className="border-b border-line">
                <button
                  type="button"
                  aria-pressed={picked?.id === t.id}
                  onClick={() => setPicked(picked?.id === t.id ? null : t)}
                  className={`w-full flex justify-between gap-3 py-2.5 px-2 -mx-2 rounded-md text-left text-sm ${picked?.id === t.id ? "bg-surface-2 font-medium" : "hover:bg-surface-2"}`}
                >
                  <span className="min-w-0">
                    <span className="block break-words text-fg">{t.title}</span>
                    <span className="block text-xs text-muted truncate">{taskParent(t)}</span>
                  </span>
                  {t.urgent && <span className="shrink-0 font-semibold">Urgent</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-sm text-muted">Every task has a day.</p>
        )}
      </Section>
    </>
  );
}

function AllTasks({ planner, onEdit }: { planner: Planner; onEdit: (t: Partial<Task>) => void }) {
  const { tasks, save } = planner;
  const today = localISO();
  const sunday = addDays(mondayOf(today), 6);
  const isInbox = (t: Task) => !t.date && !t.goalId && !t.projectId;
  const byDay = (a: Task, b: Task) => (a.date ?? "").localeCompare(b.date ?? "");
  const groups = [
    { title: "Late", list: tasks.filter((t) => t.date && t.date < today).sort(byDay) },
    { title: "This week", list: tasks.filter((t) => t.date && t.date >= today && t.date <= sunday).sort(byDay) },
    { title: "Later", list: tasks.filter((t) => t.date && t.date > sunday).sort(byDay) },
    { title: "Without a day", list: tasks.filter((t) => !t.date && !isInbox(t)) },
    { title: "Inbox", list: tasks.filter(isInbox) },
  ].filter((g) => g.list.length);

  if (!groups.length) return <p className="text-sm text-muted">No open tasks.</p>;
  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
      {groups.map((g) => (
        <Section key={g.title} title={g.title} side={g.list.filter((t) => !t.completedAt).length}>
          <ul>{g.list.map((t) => <TaskRow key={t.id} task={t} onToggle={(done) => save(t.id, { done })} onEdit={() => onEdit(t)} />)}</ul>
        </Section>
      ))}
    </div>
  );
}
