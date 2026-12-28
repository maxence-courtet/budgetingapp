"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { localISO, plural } from "@/lib/date";
import { addDays } from "@/lib/habitStats";
import { isInbox, showDay, Task } from "@/lib/planner";
import { readTask } from "@/lib/taskText";
import { LoadingState } from "@/components/ui/LoadingState";
import { LoadFailed } from "@/components/ui/LoadFailed";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { usePreferences } from "@/components/PreferencesProvider";
import { Card, CardNote } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { HabitsCard } from "@/components/HabitsCard";
import { TaskRow } from "@/components/planner/TaskRow";
import { Tick } from "@/components/planner/Tick";
import { useSessions } from "@/components/training/useSessions";
import { usePlanner } from "@/components/planner/usePlanner";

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
  const { tasks, current, loading, failed, retry, error, setError, save } = planner;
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

  const lists = groups(current, today);
  const now = lists.filter((g) => g.title !== "Next 7 days").flatMap((g) => g.list);
  const next = lists.find((g) => g.title === "Next 7 days")?.list ?? [];
  const left = now.filter((t) => !t.completedAt).length + training.sessions.filter((s) => !s.done).length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Today"
        note={<>{showDay(today, { weekday: "long", day: "numeric", month: "long" })}{doneToday > 0 && <>, <Link href="/planner/plan?view=done" className="underline underline-offset-4 hover:text-fg">{doneToday} done</Link></>}</>}
      />
      {error && <ErrorBanner message={error} onDismiss={() => setError("")} />}

      <Card>
        <form onSubmit={add} className="flex items-center gap-3 px-5 border-b border-line focus-within:bg-surface-2/40">
          <Plus size={18} strokeWidth={1.7} className="shrink-0 text-muted" aria-hidden="true" />
          <input data-bare aria-label="New task" placeholder="Add a task, like “Call mum Friday”" required maxLength={300} value={text} onChange={(e) => setText(e.target.value)} className="flex-1 min-w-0 h-[54px] bg-transparent text-[15px] outline-none" />
          {/* The day read from the words, open to change; it stays out of the way until something is typed. */}
          {text.trim() && (
            <>
              <input aria-label="Day" type="date" value={picked ?? words.date ?? ""} onChange={(e) => setPicked(e.target.value)} className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm" />
              <button type="submit" className="h-9 px-3.5 rounded-lg bg-accent text-accent-ink text-sm font-semibold hover:bg-accent-hover">Add</button>
            </>
          )}
        </form>
        <ul role="list" className="[&>li:last-child]:border-b-0">
          {training.sessions.map((s) => (
            <li key={s.id} className="flex items-center gap-3.5 min-h-[54px] px-5 py-2 border-b border-line hover:bg-surface-2/40">
              <Tick done={s.done} name={s.name} onToggle={(done) => training.toggle(s, done)} />
              <Link href={`/planner/training?plan=${s.planId}&session=${s.id}`} className="flex-1 min-w-0 flex items-center gap-4">
                <span className="flex-1 min-w-0">
                  <span className={`block text-[15px] font-[550] ${s.done ? "line-through text-faint" : "text-fg"}`}>{s.name}</span>
                  <span className="block sm:hidden text-sm text-muted">{s.summary}</span>
                </span>
                <span className="hidden sm:block w-48 shrink-0 text-sm text-muted truncate">{s.summary}</span>
              </Link>
              <span className="sm:min-w-28 text-right text-sm text-muted">Training</span>
            </li>
          ))}
          {now.map((t) => <TaskRow key={t.id} task={t} planner={planner} wide />)}
        </ul>
        {left === 0 && (
          <p className={`px-5 py-[18px] text-[15px] ${now.length || training.sessions.length ? "border-t border-line" : ""}`}>
            <strong className="font-semibold">{doneToday ? "Everything for today is done." : "Nothing planned for today."}</strong>{" "}
            <Link href="/planner/plan" className="text-muted underline underline-offset-4 hover:text-fg">Plan your week</Link>
          </p>
        )}
      </Card>

      {modules.includes("habits") && <HabitsCard today={today} onError={setError} />}

      <Card title="Next 7 days" side={<Link href="/planner/plan?view=tasks" className="underline underline-offset-4 hover:text-fg">{inbox > 0 ? `${plural(inbox, "task")} to sort` : "All tasks"}</Link>}>
        {next.length ? (
          <ul role="list" className="[&>li:last-child]:border-b-0">{next.map((t) => <TaskRow key={t.id} task={t} planner={planner} wide />)}</ul>
        ) : (
          <CardNote>Nothing planned yet.</CardNote>
        )}
      </Card>
    </div>
  );
}
