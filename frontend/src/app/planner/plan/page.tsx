"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { localISO } from "@/lib/date";
import { addDays } from "@/lib/habitStats";
import { isInbox, mondayOf, relativeDay, showDay, Task, taskParent } from "@/lib/planner";
import type { PlannedSession } from "@/lib/training";
import { LoadingState } from "@/components/ui/LoadingState";
import { LoadFailed } from "@/components/ui/LoadFailed";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Section } from "@/components/planner/Section";
import { TaskCheck, TaskRow } from "@/components/planner/TaskRow";
import { openTask } from "@/components/planner/NewTask";
import { Tick } from "@/components/planner/Tick";
import { useSessions } from "@/components/training/useSessions";
import { usePlanner, Planner } from "@/components/planner/usePlanner";

const VIEWS = [
  { id: "week", label: "Week" },
  { id: "tasks", label: "All tasks" },
  { id: "done", label: "Done" },
];

export default function PlanPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading your plan…" />}>
      <Plan />
    </Suspense>
  );
}

function Plan() {
  const planner = usePlanner();
  const asked = useSearchParams().get("view");
  const view = VIEWS.some((v) => v.id === asked) ? asked : "week";

  if (planner.loading) return <LoadingState message="Loading your plan…" />;
  if (planner.failed) return <LoadFailed what="Your plan" onRetry={planner.retry} />;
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
      </div>
      {planner.error && <ErrorBanner message={planner.error} onDismiss={() => planner.setError("")} />}
      {view === "week" ? <Week planner={planner} /> : view === "tasks" ? <AllTasks planner={planner} /> : <Done planner={planner} />}
    </div>
  );
}

/**
 * Seven days side by side. A task is planned by picking it below, then the day, or by dragging it: between days, up
 * from the lists, or down to have no day.
 */
function Week({ planner }: { planner: Planner }) {
  const { tasks, toggle, move, loadDone } = planner;
  const today = localISO();
  const [shift, setShift] = useState(0);
  const [picked, setPicked] = useState<Task | null>(null);
  const monday = addDays(mondayOf(today), shift * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const open = tasks.filter((t) => !t.completedAt);
  const lists = [
    // Late tasks of the week shown are already in its columns, in red.
    { title: "Late", list: open.filter((t) => t.date && t.date < today && !days.includes(t.date)) },
    { title: "Not planned yet", list: open.filter((t) => !t.date) },
  ];
  /** The task being dragged, and the day (or "none") it is over. */
  const [dragged, setDragged] = useState<Task | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const training = useSessions(monday, addDays(monday, 6), planner.setError);
  const [draggedSession, setDraggedSession] = useState<PlannedSession | null>(null);

  useEffect(() => {
    loadDone({ from: monday, to: addDays(monday, 6) });
  }, [loadDone, monday]);

  useEffect(() => {
    if (!picked) return;
    const cancel = (e: KeyboardEvent) => e.key === "Escape" && setPicked(null);
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [picked]);

  const endDrag = () => {
    setDragged(null);
    setDraggedSession(null);
    setOver(null);
  };
  const drag = (t: Task) => ({
    draggable: !t.completedAt,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", t.title);
      setPicked(null);
      setDragged(t);
    },
    onDragEnd: endDrag,
  });
  const dragSession = (s: PlannedSession) => ({
    draggable: !s.done,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", s.name);
      setPicked(null);
      setDraggedSession(s);
    },
    onDragEnd: endDrag,
  });
  /** Somewhere a task can be dropped: a day from today on, or null for no day. */
  const drop = (day: string | null) => {
    // A session belongs to a day of its plan; it is skipped on the Training page, not here.
    const from = dragged ? dragged.date : draggedSession?.date;
    if ((!dragged && !(draggedSession && day)) || from === day || (day && day < today)) return {};
    const here = day ?? "none";
    return {
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault();
        if (over !== here) setOver(here);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === here ? null : o));
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        if (dragged) move(dragged, day);
        else if (draggedSession && day) training.move(draggedSession, day);
        endDrag();
      },
    };
  };

  async function place(day: string) {
    if (picked && (await move(picked, day))) setPicked(null);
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
              {...drop(d)}
              className={`group/day flex flex-col min-w-0 px-2 pt-2 pb-3 sm:min-h-72 border-t-2 ${d === today ? "border-t-[#257de0]" : "border-t-transparent"} ${over === d ? "bg-surface-2" : ""}`}
            >
              <header className="flex items-baseline justify-between mb-2">
                <span className={`text-xl font-semibold ${d < today ? "text-faint" : "text-fg"}`}>{showDay(d, { day: "numeric" })}</span>
                <span className="text-xs text-muted">{showDay(d, { weekday: "short" })}</span>
              </header>
              <ul>
                {training.sessions.filter((s) => s.date === d).map((s) => (
                  <li key={s.id} {...dragSession(s)} className={`flex gap-2 py-2 border-t border-line ${s.done ? "" : "cursor-grab"} ${draggedSession?.id === s.id ? "opacity-40" : ""}`}>
                    <Tick done={s.done} name={s.name} onToggle={(done) => training.toggle(s, done)} />
                    <Link href={`/planner/training?plan=${s.planId}&session=${s.id}`} draggable={false} className="min-w-0 text-sm leading-snug">
                      <span className={`block break-words ${s.done ? "line-through text-faint" : "text-fg"}`}>{s.name}</span>
                      <span className="block text-xs text-muted">{s.summary}</span>
                    </Link>
                  </li>
                ))}
                {tasks.filter((t) => t.date === d).map((t) => (
                  <li key={t.id} {...drag(t)} className={`flex gap-2 py-2 border-t border-line ${t.completedAt ? "" : "cursor-grab"} ${dragged?.id === t.id ? "opacity-40" : ""}`}>
                    <TaskCheck task={t} onToggle={(done) => toggle(t, done)} />
                    <button type="button" onClick={() => openTask(t)} className="min-w-0 text-left text-sm leading-snug">
                      <span className={`block break-words ${t.completedAt ? "line-through text-faint" : t.date! < today ? "text-loss" : "text-fg"}`}>{t.title}</span>
                      <span className="block text-xs text-muted break-words">{taskParent(t)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {picked ? (
                d >= today && <button type="button" onClick={() => place(d)} className="mt-auto h-9 rounded-md border border-line-strong text-xs font-medium text-fg hover:border-fg hover:bg-surface">Move to {showDay(d, { weekday: "short", day: "numeric" })}</button>
              ) : (
                <button
                  type="button"
                  onClick={() => openTask({ date: d })}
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
      {lists.map(({ title, list }) => {
        const late = title === "Late";
        if (late && !list.length) return null;
        return (
          <div key={title} {...(late ? {} : drop(null))} className={over === "none" && !late ? "bg-surface-2" : ""}>
            <Section title={title} side={picked && list.includes(picked) ? <button type="button" onClick={() => setPicked(null)} className="underline underline-offset-4">Cancel</button> : list.length ? "Pick or drag one to a day" : ""}>
              {list.length ? (
                <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8">
                  {list.map((t) => (
                    <li key={t.id} {...drag(t)} className={`flex items-start gap-3 border-b border-line cursor-grab ${dragged?.id === t.id ? "opacity-40" : ""}`}>
                      <span className="pt-3"><TaskCheck task={t} onToggle={(done) => toggle(t, done)} /></span>
                      <button
                        type="button"
                        aria-pressed={picked?.id === t.id}
                        onClick={() => setPicked(picked?.id === t.id ? null : t)}
                        className={`flex-1 min-w-0 flex justify-between gap-3 py-2.5 px-2 rounded-md text-left text-sm ${picked?.id === t.id ? "bg-surface-2 font-medium" : "hover:bg-surface-2"}`}
                      >
                        <span className="min-w-0">
                          <span className="block break-words text-fg">{t.title}</span>
                          <span className="block text-xs text-muted truncate">{taskParent(t)}</span>
                        </span>
                        {late ? <span className="shrink-0 font-semibold text-loss">{relativeDay(t.date!, today)}</span> : t.urgent && <span className="shrink-0 font-semibold">Urgent</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-4 text-sm text-muted">{open.length ? "Every open task has a day." : "No open tasks. Press N to add one."}</p>
              )}
            </Section>
          </div>
        );
      })}
    </>
  );
}

/** Finished tasks by the day they were finished, latest first. Un-ticking one opens it again. */
function Done({ planner }: { planner: Planner }) {
  const { tasks, loadDone } = planner;
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    loadDone({ limit: "1000" }).finally(() => setLoaded(true));
  }, [loadDone]);

  const byDay = new Map<string, Task[]>();
  for (const t of tasks.filter((t) => t.completedAt).sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))) {
    const day = localISO(new Date(t.completedAt!));
    byDay.set(day, [...(byDay.get(day) ?? []), t]);
  }
  if (!byDay.size) return loaded ? <p className="text-sm text-muted">No finished tasks yet. Tick one and it is kept here.</p> : <LoadingState message="Loading finished tasks…" />;
  return (
    <div className="space-y-10">
      {[...byDay].map(([day, list]) => (
        <Section key={day} title={relativeDay(day)} side={list.length}>
          <ul>{list.map((t) => <TaskRow key={t.id} task={t} planner={planner} showDate={false} />)}</ul>
        </Section>
      ))}
    </div>
  );
}

function AllTasks({ planner }: { planner: Planner }) {
  const tasks = planner.current;
  const today = localISO();
  const sunday = addDays(mondayOf(today), 6);
  const byDay = (a: Task, b: Task) => (a.date ?? "").localeCompare(b.date ?? "");
  const groups = [
    { title: "Late", list: tasks.filter((t) => t.date && t.date < today).sort(byDay) },
    { title: "This week", list: tasks.filter((t) => t.date && t.date >= today && t.date <= sunday).sort(byDay) },
    { title: "Later", list: tasks.filter((t) => t.date && t.date > sunday).sort(byDay) },
    { title: "Without a day", list: tasks.filter((t) => !t.date && !isInbox(t)) },
    { title: "Inbox", list: tasks.filter(isInbox) },
  ].filter((g) => g.list.length);

  if (!groups.length) return <p className="text-sm text-muted">No open tasks. Press N to add one.</p>;
  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
      {groups.map((g) => (
        <Section key={g.title} title={g.title} side={g.list.filter((t) => !t.completedAt).length}>
          <ul>{g.list.map((t) => <TaskRow key={t.id} task={t} planner={planner} />)}</ul>
        </Section>
      ))}
    </div>
  );
}
